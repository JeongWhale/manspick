// 예약별 수신자와 안내 문구를 확인하고 알림톡 접수 또는 채널 수동 발송을 기록합니다.
import { useCallback, useEffect, useState } from 'react';
import { Button, Loading, Notice, Panel, TemplateBlock } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { Dialog, SelectField, TextField } from '@manspick/design-system/patterns';
import type { KakaoDeliveryState, ShootDetail, ShootMessagesDTO } from '@manspick/contracts';
import { api } from '@manspick/web/client';
import { dateTime } from '@manspick/web/format';
import styles from './shoot-detail.module.css';
import operations from './operations.module.css';

const deliveryLabels: Record<KakaoDeliveryState, string> = {
  accepted: '알림톡 접수 완료',
  manually_confirmed: '채널 수동 발송 완료',
  submitting: '접수 처리 중',
  unknown: '접수 여부 확인 필요',
  retryable: '재시도 가능',
  rejected: '접수 거절',
};
const recordLabels: Record<string, string> = {
  ...deliveryLabels,
  cancelled: '취소',
  local_pending: '수동 발송 대기',
};

type ShootTemplate = ShootMessagesDTO['templates'][number];
type Preview = Pick<
  ShootTemplate,
  'renderedBody' | 'previewToken' | 'sendUnavailableReason' | 'missingVariables'
> & {
  recipient: ShootMessagesDTO['recipient'];
};

function MessageComposer({
  template,
  recipient,
  path,
  disabled,
  submit,
}: {
  template: ShootTemplate;
  recipient: ShootMessagesDTO['recipient'];
  path: string;
  disabled: boolean;
  submit: (endpoint: string, confirmation: string, payload: object) => Promise<void>;
}) {
  const [variables, setVariables] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState<{ template: ShootTemplate; result: Preview }>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const fields = template.manualVariables ?? [];
  const ready = fields.every((name) => variables[name]?.trim());
  const preview =
    fields.length > 0
      ? custom?.template === template
        ? custom.result
        : undefined
      : { ...template, recipient };
  const missing = preview?.missingVariables ?? [];
  const incomplete =
    missing.length > 0 && (template.key.startsWith('manual-') || fields.length > 0);
  const shownRecipient = preview?.recipient ?? recipient;
  const locked = disabled || loading;

  async function prepare() {
    setLoading(true);
    setError('');
    try {
      const result = await api<Preview>(`${path}/preview`, {
        method: 'POST',
        body: JSON.stringify({ variables }),
      });
      setCustom({ template, result });
    } catch (cause) {
      setCustom(undefined);
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  }

  if (template.sent)
    return (
      <Notice>
        {template.deliveryState ? deliveryLabels[template.deliveryState] : '수동 발송 완료'} ·{' '}
        {template.title}
      </Notice>
    );
  return (
    <>
      {template.condition && <p className={operations.hint}>{template.condition}</p>}
      {shownRecipient && (
        <p className={operations.hint}>
          받는 고객 · {shownRecipient.name} · {shownRecipient.phoneMasked || '연락처 미등록'}
        </p>
      )}
      {fields.map((name) => (
        <TextField
          key={name}
          label={name}
          value={variables[name] ?? ''}
          autoComplete="off"
          disabled={locked}
          type={name.endsWith('링크') ? 'url' : 'text'}
          onValueChange={(value) => {
            setVariables({ ...variables, [name]: value });
            setCustom(undefined);
            setError('');
          }}
        />
      ))}
      {fields.length > 0 && (
        <Button variant="secondary" disabled={locked || !ready} loading={loading} onClick={prepare}>
          입력한 값으로 미리보기
        </Button>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {preview && (
        <>
          {incomplete ? (
            <Notice>안내에 필요한 값을 확인해 주세요. {missing.join(', ')}</Notice>
          ) : (
            <TemplateBlock
              key={preview.renderedBody}
              title={template.title}
              message={preview.renderedBody}
              recommendation={
                template.deliveryState ? deliveryLabels[template.deliveryState] : undefined
              }
              variableHint=""
              onSentChange={
                !locked && (!template.deliveryState || template.deliveryState === 'rejected')
                  ? () =>
                      void submit(
                        `${path}/complete`,
                        '카카오채널에서 직접 보낸 내역을 기록했습니다.',
                        { variables },
                      )
                  : undefined
              }
            />
          )}
          {preview.sendUnavailableReason && (
            <p className={operations.hint}>{preview.sendUnavailableReason}</p>
          )}
          <Button
            disabled={
              locked || incomplete || !!preview.sendUnavailableReason || !preview.previewToken
            }
            onClick={() =>
              void submit(`${path}/send`, '솔라피가 알림톡 발송 요청을 접수했습니다.', {
                previewToken: preview.previewToken,
                variables,
              })
            }
          >
            {template.deliveryState === 'retryable' ? '알림톡 발송 재시도' : '카카오 알림톡 발송'}
          </Button>
        </>
      )}
    </>
  );
}

export function ShootMessages({ shoot }: { shoot: Pick<ShootDetail, 'id' | 'stage'> }) {
  const [data, setData] = useState<ShootMessagesDTO>();
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [selectedKey, setSelectedKey] = useState('');
  const path = `/shoots/${encodeURIComponent(shoot.id)}/messages`;
  const refresh = useCallback(
    (signal?: AbortSignal) =>
      api<ShootMessagesDTO>(path, { signal })
        .then((result) => {
          if (!signal?.aborted) setData(result);
        })
        .catch((cause: Error) => {
          if (!signal?.aborted) {
            setData(undefined);
            setError(cause.message);
          }
        })
        .finally(() => {
          if (!signal?.aborted) setLoading(false);
        }),
    [path],
  );

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).then(() => {
      if (controller.signal.aborted || location.hash !== '#customer-messages') return;
      setSelectedKey(new URLSearchParams(location.search).get('messageTemplate') ?? '');
      setOpen(true);
    });
    return () => controller.abort();
  }, [refresh, shoot.stage]);

  async function submit(endpoint: string, confirmation: string, payload: object = {}) {
    if (saving || loading) return;
    setSaving(true);
    setError('');
    setFeedback('');
    try {
      await api(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setFeedback(confirmation);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      await refresh();
      setSaving(false);
    }
  }

  function reload() {
    setLoading(true);
    setError('');
    setFeedback('');
    void refresh();
  }

  const template = data?.templates.find((item) => item.key === selectedKey);
  const hasMessages = Boolean(data?.templates.length || data?.items.length);
  const locked = saving || loading;
  return (
    <Panel className={styles.summaryPanel} id="customer-messages">
      <div className={operations.heading}>
        <h3 className={styles.panelTitle}>
          <Icon name="chat" size={18} />
          고객 안내 메시지
        </h3>
        {hasMessages ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={locked}
            onClick={() => {
              setOpen(true);
              reload();
            }}
          >
            카카오톡 안내 보기
          </Button>
        ) : (
          (data || error) && (
            <Button size="sm" variant="ghost" loading={loading} onClick={reload}>
              새로고침
            </Button>
          )
        )}
      </div>
      {error && !open && <Notice tone="error">{error}</Notice>}
      {!data && !error && <Loading />}
      {data &&
        (hasMessages ? (
          <p className={operations.counts}>
            <span>
              현재 안내 <strong>{data.templates.length}건</strong>
            </span>
            <span>
              알림 기록 <strong>{data.items.length}건</strong>
            </span>
          </p>
        ) : (
          <p className={operations.hint}>이 예약에 해당하는 안내가 없습니다.</p>
        ))}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="고객 안내 메시지"
        actions={
          <Button
            size="sm"
            variant="secondary"
            loading={loading}
            disabled={saving}
            onClick={reload}
          >
            새로고침
          </Button>
        }
      >
        {error && <Notice tone="error">{error}</Notice>}
        {feedback && <Notice tone="success">{feedback}</Notice>}
        {open && !data && loading && <Loading />}
        {open && data && data.templates.length > 0 && (
          <SelectField
            label="보낼 안내"
            value={template?.key ?? ''}
            disabled={locked}
            options={[
              { value: '', label: '주문한 서비스와 단계에 맞는 안내를 선택하세요' },
              ...data.templates.map((item) => ({ value: item.key, label: item.title })),
            ]}
            onValueChange={(key) => {
              setSelectedKey(key);
              setFeedback('');
              setError('');
            }}
          />
        )}
        {open && data && template && (
          <MessageComposer
            key={template.key}
            template={template}
            recipient={data.recipient}
            path={`${path}/${encodeURIComponent(template.key)}`}
            disabled={locked}
            submit={submit}
          />
        )}
        {open && Boolean(data?.items.length) && <h3 className={styles.panelTitle}>알림 기록</h3>}
        {open &&
          data?.items.map((item) => {
            const kakao = item.kind.startsWith('kakao:');
            const manual = item.kind.startsWith('template:');
            const key = item.kind.slice(item.kind.indexOf(':') + 1);
            const title =
              kakao || manual
                ? (data.templates.find((entry) => entry.key === key)?.title ?? '고객 안내')
                : item.kind || '진행 안내';
            return (
              <TemplateBlock
                key={item.id}
                title={title}
                message={item.body}
                sent={item.state === 'accepted' || item.state === 'manually_confirmed'}
                recommendation={recordLabels[item.state] ?? item.state}
                variableHint={dateTime(item.sendAt)}
                onSentChange={
                  !locked && item.state === 'local_pending' && !kakao && !manual
                    ? () =>
                        void submit(
                          `/notifications/${encodeURIComponent(item.id)}/complete`,
                          '카카오채널에서 직접 보낸 내역을 기록했습니다.',
                        )
                    : undefined
                }
              />
            );
          })}
        {open && data && !hasMessages && !error && (
          <p className={operations.hint}>이 예약에 해당하는 안내가 없습니다.</p>
        )}
      </Dialog>
    </Panel>
  );
}
