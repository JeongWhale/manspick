// 단계별 안내 목록과 구조화된 노출 조건을 편집하고 해당 고객에게만 미리보기를 보여줍니다.
import { useEffect, useState } from 'react';
import { BOARD_STAGE_LABELS, STAFF_STAGE_LABELS, type StaffRole } from '@manspick/domain';
import {
  Button,
  EmptyState,
  Loading,
  Notice,
  Panel,
  Switch,
} from '@manspick/design-system/components';
import {
  ChipGroup,
  Dialog,
  SelectField,
  TextArea,
  TextField,
} from '@manspick/design-system/patterns';
import type {
  AddonDTO,
  MessageTemplateDTO,
  PackageDTO,
  ShootDetail,
  TemplateRules,
} from '@manspick/contracts';
import { api } from '@manspick/web/client';
import { PageHeading } from '../workspace/page-heading';
import { useShootList } from '../workspace/use-shoot-list';
import { ShootListControls } from '../workspace/shoot-list-controls';
import { shootHref } from '../workspace/model';
import { templateMatches } from './template-model';
import styles from './management.module.css';
import templateStyles from './template-conditions.module.css';

const variables = [
  '고객명',
  '촬영일',
  '촬영시간',
  '장소',
  '디렉터',
  '패키지',
  '의상벌수',
  '부가서비스',
  'OS링크',
  '입금은행',
  '입금계좌',
  '예금주',
  '예약링크',
  '인스타그램',
  '다운로드링크',
  '다운로드비밀번호',
];
const emptyRules: TemplateRules = { stages: [], packageIds: [], addonIds: [], roles: [] };
const roleOptions = [
  { value: 'admin', label: '관리자' },
  { value: 'staff', label: '직원' },
  { value: 'director', label: '디렉터' },
] satisfies { value: StaffRole; label: string }[];

type Catalog = { packages: PackageDTO[]; addons: AddonDTO[] };

export function Templates({ role }: { role: StaffRole }) {
  const [items, setItems] = useState<MessageTemplateDTO[]>();
  const [catalog, setCatalog] = useState<Catalog>({ packages: [], addons: [] });
  const [draft, setDraft] = useState<MessageTemplateDTO>();
  const [error, setError] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [success, setSuccess] = useState('');
  const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState(false);
  const [key, setKey] = useState('');
  const [customer, setCustomer] = useState<Pick<ShootDetail, 'id' | 'customerName'>>();
  const [detail, setDetail] = useState<ShootDetail>();
  const [revision, setRevision] = useState(0);
  const [customerPicker, setCustomerPicker] = useState(false);
  const [previewStarted, setPreviewStarted] = useState(false);
  const [descriptionOpen, setDescriptionOpen] = useState(false);
  const previewList = useShootList(previewStarted ? 'template-preview' : undefined);
  const shoots = previewList.shoots ?? [];
  const shoot = customer ?? detail ?? shoots[0];
  const previewChoices =
    shoot && !shoots.some((item) => item.id === shoot.id) ? [shoot, ...shoots] : shoots;
  function selectCustomer(id: string) {
    setCustomer(previewChoices.find((item) => item.id === id));
  }

  const previewShootId = shoot?.id;
  useEffect(() => {
    let active = true;
    Promise.all([api<{ items: MessageTemplateDTO[] }>('/templates'), api<Catalog>('/catalog')])
      .then(([data, products]) => {
        if (active) {
          setItems(data.items);
          setCatalog(products);
          setDraft(data.items.find((item) => item.key === '06-preparation') ?? data.items[0]);
          setError('');
        }
      })
      .catch((cause) => {
        if (active) setError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [revision]);
  useEffect(() => {
    if (!previewShootId) return;
    let active = true;
    api<ShootDetail>(`/shoots/${encodeURIComponent(previewShootId)}?assignment=deferred`)
      .then((value) => {
        if (active) {
          setDetail(value);
          setPreviewError('');
        }
      })
      .catch((cause) => {
        if (active) setPreviewError(cause.message);
      });
    return () => {
      active = false;
    };
  }, [previewShootId]);
  const previewCustomer = detail?.id === shoot?.id ? detail : undefined;
  const applicable = Boolean(
    draft &&
    previewCustomer &&
    templateMatches(
      draft,
      {
        stage: previewCustomer.stage,
        packageId: previewCustomer.packageId,
        addonIds: previewCustomer.addons.map((addon) => addon.id),
      },
      role,
    ),
  );
  const preview =
    applicable && draft && previewCustomer ? renderPreview(draft.body, previewCustomer) : '';
  const templateGroups = [
    ...STAFF_STAGE_LABELS.map((label, index) => ({
      label: `${index + 1} · ${label}`,
      items: items?.filter(
        (item) => item.rules?.stages.length === 1 && item.rules.stages[0] === index + 1,
      ),
    })),
    {
      label: '여러 단계에 적용',
      items: items?.filter((item) => (item.rules?.stages.length ?? 0) > 1),
    },
    { label: '모든 단계에 적용', items: items?.filter((item) => !item.rules?.stages.length) },
  ];

  function edit(next: MessageTemplateDTO) {
    setDraft(next);
    setSuccess('');
  }

  function editBody(body: string) {
    if (draft) edit({ ...draft, body, solapiTemplateId: null });
  }

  async function save() {
    if (!draft) return;
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      await api(`/templates/${encodeURIComponent(draft.key)}`, {
        method: 'POST',
        body: JSON.stringify(draft),
      });
      const data = await api<{ items: MessageTemplateDTO[] }>('/templates');
      setItems(data.items);
      setDraft(data.items.find((item) => item.key === draft.key) ?? draft);
      setSuccess('템플릿을 저장했습니다. 외부 메시지는 발송하지 않았습니다.');
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function openPreview() {
    setPreviewStarted(true);
    setCustomerPicker(true);
  }

  function navigationItem(item: MessageTemplateDTO) {
    return (
      <button
        type="button"
        key={item.key}
        data-active={draft?.key === item.key}
        aria-current={draft?.key === item.key ? 'true' : undefined}
        onClick={() => edit(item)}
      >
        <span>{item.title}</span>
        {!item.active && <small>{item.condition.includes('초안') ? '초안' : '비활성'}</small>}
      </button>
    );
  }

  return (
    <div className={styles.screen}>
      <PageHeading
        title="안내 템플릿"
        description="카카오채널로 보낼 안내문을 편집하고, 고객별로 적용되는 문구를 미리 확인합니다."
        actions={
          <>
            <Button variant="secondary" onClick={openPreview}>
              미리보기 고객 선택
            </Button>
            <Button onClick={() => setAdd(true)}>+ 템플릿 추가</Button>
          </>
        }
      />
      {error && (
        <Notice tone="error">
          {error}
          <Button size="sm" variant="ghost" onClick={() => setRevision((value) => value + 1)}>
            다시 불러오기
          </Button>
        </Notice>
      )}
      {success && <Notice tone="success">{success}</Notice>}
      {!items ? (
        !error && <Loading />
      ) : (
        <div className={styles.templateLayout}>
          {items.length > 0 && (
            <div className={styles.templatePicker}>
              <SelectField
                label="편집할 템플릿"
                value={draft?.key ?? ''}
                options={[
                  ...(draft && !items.some((item) => item.key === draft.key) ? [draft] : []),
                  ...items,
                ].map((item) => ({ value: item.key, label: item.title }))}
                onValueChange={(key) => {
                  const next = items.find((item) => item.key === key);
                  if (next) edit(next);
                }}
              />
            </div>
          )}
          <nav className={styles.templateNav} aria-label="안내 템플릿">
            {templateGroups.map(({ label, items: groupItems }) =>
              groupItems?.length ? (
                <section key={label}>
                  <h2>{label}</h2>
                  {groupItems.map(navigationItem)}
                </section>
              ) : null,
            )}
            {!items.length && <EmptyState title="등록된 템플릿이 없습니다" />}
          </nav>
          {draft ? (
            <Panel className={styles.templateEditor}>
              <div className={styles.editorHeading}>
                <TextField
                  label="템플릿 제목"
                  value={draft.title}
                  onValueChange={(title) => edit({ ...draft, title })}
                />
                <Switch
                  label="활성"
                  checked={draft.active}
                  disabled={busy}
                  onCheckedChange={(active) => edit({ ...draft, active })}
                />
              </div>
              {!draft.active && draft.condition.includes('초안') && (
                <Notice>
                  원본에서 본문을 확인하지 못한 안내 초안입니다. 운영 문구와 조건을 확인하고
                  저장·활성화해주세요.
                </Notice>
              )}
              <div className={styles.conditions}>
                <div className={styles.conditionHeading}>
                  <h3>노출 조건</h3>
                  <Button size="sm" variant="ghost" onClick={() => setDescriptionOpen(true)}>
                    설명 편집
                  </Button>
                </div>
                <ConditionRow
                  label="단계 · 상태"
                  options={BOARD_STAGE_LABELS.map((label, index) => ({
                    value: String(index + 1),
                    label: `${index + 1} · ${label}`,
                  }))}
                  values={(draft.rules?.stages ?? []).map(String)}
                  disabled={busy}
                  onChange={(values) =>
                    edit({
                      ...draft,
                      rules: { ...(draft.rules ?? emptyRules), stages: values.map(Number) },
                    })
                  }
                />
                <ConditionRow
                  label="패키지"
                  options={catalog.packages.map((pack) => ({ value: pack.id, label: pack.name }))}
                  values={draft.rules?.packageIds ?? []}
                  disabled={busy}
                  onChange={(values) =>
                    edit({
                      ...draft,
                      rules: { ...(draft.rules ?? emptyRules), packageIds: values },
                    })
                  }
                />
                <ConditionRow
                  label="부가서비스"
                  options={catalog.addons.map((addon) => ({ value: addon.id, label: addon.name }))}
                  values={draft.rules?.addonIds ?? []}
                  disabled={busy}
                  onChange={(values) =>
                    edit({ ...draft, rules: { ...(draft.rules ?? emptyRules), addonIds: values } })
                  }
                />
                <ConditionRow
                  label="발송 담당"
                  options={roleOptions}
                  values={draft.rules?.roles ?? []}
                  disabled={busy}
                  onChange={(values) =>
                    edit({
                      ...draft,
                      rules: { ...(draft.rules ?? emptyRules), roles: values as StaffRole[] },
                    })
                  }
                />
              </div>
              <div className={styles.variables}>
                <span>변수 삽입</span>
                {variables.map((variable) => (
                  <Button
                    size="sm"
                    variant="secondary"
                    key={variable}
                    onClick={() => editBody(`${draft.body}{${variable}}`)}
                  >{`{${variable}}`}</Button>
                ))}
              </div>
              <TextArea
                label="안내 본문"
                className={styles.templateBody}
                value={draft.body}
                onValueChange={editBody}
                rows={10}
              />
              <TextField
                label="솔라피 승인 템플릿 ID"
                hint="본문과 변수가 일치하는 승인 템플릿 ID를 입력하세요. ID가 없어도 문구를 복사해 카카오채널에서 보낼 수 있습니다."
                value={draft.solapiTemplateId ?? ''}
                disabled={busy}
                onValueChange={(value) =>
                  edit({ ...draft, solapiTemplateId: value.trim() || null })
                }
              />
              <div className={styles.cardHeading}>
                <span className={styles.muted}>변경 내용은 저장 후 적용됩니다.</span>
                <span className={styles.muted}>글자 수 {draft.body.length}</span>
              </div>
              <Button
                loading={busy}
                disabled={!draft.title.trim() || !draft.body.trim()}
                onClick={save}
              >
                변경 내용 저장
              </Button>
            </Panel>
          ) : (
            <Panel className={styles.templateEditor}>
              <EmptyState title="등록된 안내 템플릿이 없습니다" />
              <Button onClick={() => setAdd(true)}>템플릿 추가</Button>
            </Panel>
          )}
          <aside className={styles.preview}>
            <SelectField
              label={`카카오채널 미리보기 · ${shoot?.customerName ?? '고객 선택'}`}
              value={shoot?.id ?? ''}
              onValueChange={selectCustomer}
              disabled={!previewChoices.length}
              options={
                previewChoices.length
                  ? previewChoices.map((item) => ({ value: item.id, label: item.customerName }))
                  : [
                      {
                        value: '',
                        label:
                          previewStarted && previewList.shoots
                            ? '등록된 고객 없음'
                            : '선택한 고객 없음',
                      },
                    ]
              }
            />
            {previewError ? (
              <p role="alert">{previewError}</p>
            ) : preview ? (
              <div className={styles.bubble}>{preview}</div>
            ) : (
              <div className={styles.bubble}>
                {!draft?.active
                  ? '비활성 템플릿은 고객 안내에 표시되지 않습니다.'
                  : !shoot
                    ? '미리볼 고객을 선택해주세요.'
                    : !previewCustomer
                      ? '고객 정보를 불러오는 중입니다.'
                      : '이 고객·현재 직원 역할은 템플릿 노출 조건에 해당하지 않습니다.'}
              </div>
            )}
            <p>
              예약·다운로드 링크, 인스타그램, 다운로드 비밀번호는 고객 안내에서 입력합니다. 입금
              정보는 발송 전 운영 설정값으로 채워집니다.
            </p>
            {previewCustomer && applicable && draft && (
              <a
                href={`${shootHref(previewCustomer.id)}?messageTemplate=${encodeURIComponent(draft.key)}#customer-messages`}
              >
                {previewCustomer.customerName} 고객의 발송 화면 열기
              </a>
            )}
          </aside>
        </div>
      )}
      <Dialog
        open={add}
        onOpenChange={setAdd}
        title="안내 템플릿 추가"
        actions={
          <Button
            disabled={
              !/^[a-zA-Z0-9_-]+$/.test(key) || Boolean(items?.some((item) => item.key === key))
            }
            onClick={() => {
              edit({
                key,
                title: '새 안내',
                body: '',
                condition: '',
                active: false,
                auto: false,
                rules: { stages: [], packageIds: [], addonIds: [], roles: [] },
              });
              setAdd(false);
            }}
          >
            본문 작성
          </Button>
        }
      >
        <TextField
          label="템플릿 식별 이름"
          hint="영문·숫자·하이픈·밑줄, 기존 이름과 다르게 입력해주세요."
          value={key}
          onValueChange={setKey}
        />
      </Dialog>
      <Dialog open={customerPicker} onOpenChange={setCustomerPicker} title="미리보기 고객 선택">
        <ShootListControls list={previewList} />
        {previewList.error ? (
          <Notice tone="error">
            {previewList.error}
            <Button variant="ghost" size="sm" onClick={previewList.retry}>
              다시 불러오기
            </Button>
          </Notice>
        ) : !previewList.shoots ? (
          <Loading />
        ) : (
          <SelectField
            label="고객"
            value=""
            onValueChange={(value) => {
              selectCustomer(value);
              setCustomerPicker(false);
            }}
            options={
              shoots.length
                ? [
                    { value: '', label: '고객 선택' },
                    ...shoots.map((item) => ({
                      value: item.id,
                      label: `${item.customerName} · ${item.packageName}`,
                    })),
                  ]
                : [{ value: '', label: '등록된 고객 없음' }]
            }
          />
        )}
      </Dialog>
      <Dialog
        open={descriptionOpen}
        onOpenChange={setDescriptionOpen}
        title="조건 설명"
        description="설명은 자동 필터에 사용하지 않습니다. 단계·패키지·부가서비스·담당 조건으로 판단합니다."
      >
        {draft && (
          <TextField
            label="운영자가 읽을 설명"
            value={draft.condition}
            onValueChange={(condition) => edit({ ...draft, condition })}
          />
        )}
      </Dialog>
    </div>
  );
}

function ConditionRow({
  label,
  options,
  values,
  onChange,
  disabled,
}: {
  label: string;
  options: { value: string; label: string }[];
  values: string[];
  onChange: (values: string[]) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className={styles.conditionRow}>
      <span>{label}</span>
      <div>
        {values.length ? (
          <ChipGroup
            label={`${label} 선택 조건`}
            hideLabel
            mode="remove"
            options={options}
            value={values}
            onValueChange={onChange}
            disabled={disabled}
          />
        ) : (
          <Button
            size="sm"
            variant="secondary"
            className={templateStyles.emptyRule}
            disabled={disabled}
            onClick={() => setOpen(true)}
          >
            조건 없음
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className={styles.addRule}
          disabled={disabled}
          aria-label={`${label} 조건 선택`}
          onClick={() => setOpen(true)}
        >
          +
        </Button>
      </div>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={`${label} 노출 조건`}
        description="여러 항목은 하나라도 해당하면 일치합니다. 아무것도 선택하지 않으면 이 조건을 제한하지 않습니다."
      >
        <div className={styles.ruleOptions}>
          <ChipGroup
            label={`${label} 조건`}
            hideLabel
            options={options}
            value={values}
            onValueChange={onChange}
            disabled={disabled}
          />
        </div>
        <Button size="sm" variant="ghost" onClick={() => onChange([])} disabled={disabled}>
          조건 없음으로 변경
        </Button>
      </Dialog>
    </div>
  );
}

function renderPreview(body: string, shoot: ShootDetail) {
  const startsAt = shoot.startsAt ? new Date(shoot.startsAt) : null;
  const values: Record<string, string | undefined> = {
    고객명: shoot.customerName,
    촬영일: startsAt
      ? new Intl.DateTimeFormat('ko-KR', {
          month: 'numeric',
          day: 'numeric',
          weekday: 'short',
          timeZone: 'Asia/Seoul',
        }).format(startsAt)
      : undefined,
    촬영시간: startsAt
      ? new Intl.DateTimeFormat('ko-KR', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Asia/Seoul',
        }).format(startsAt)
      : undefined,
    장소: shoot.preparation?.location.meetingPlace,
    디렉터: shoot.directorName ?? undefined,
    패키지: shoot.packageName,
    의상벌수: String(shoot.package.outfits),
    부가서비스: shoot.addons
      .map((addon) => `${addon.name}${addon.quantity > 1 ? ` ×${addon.quantity}` : ''}`)
      .join(' · '),
  };
  return body.replace(/\{([^{}]+)\}/g, (match, name: string) => values[name] ?? match);
}
