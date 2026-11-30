// 운영 설정에서 장소·계좌·안내 템플릿·상품·직원 관리를 엽니다.
import { useState } from 'react';
import {
  Badge,
  Button,
  EmptyState,
  Loading,
  Notice,
  Panel,
} from '@manspick/design-system/components';
import { Dialog, InfoRow, Tabs, TextArea, TextField } from '@manspick/design-system/patterns';
import type { OperationsSettingsDTO, SettingsSectionsDTO } from '@manspick/contracts';
import type { StaffRole } from '@manspick/domain';
import type { View } from '../workspace/model';
import { PageHeading } from '../workspace/page-heading';
import { Packages } from './packages';
import { Templates } from './templates';
import { useSettings } from './use-settings';
import { SettingsHistory } from './settings-history';
import { StaffAccounts } from './staff-accounts';
import { PolicyEditor } from './policy-editor';
import type { PolicySection } from './policy-editor';
import styles from './management.module.css';

type Neighborhood = OperationsSettingsDTO['neighborhoods'][number];

type SettingsView = 'settings' | 'templates' | 'packages' | 'accounts';

export function Settings({
  actorId,
  role,
  view,
  onNavigate,
}: {
  actorId: string;
  role: StaffRole;
  view: SettingsView;
  onNavigate: (view: View) => void;
}) {
  return (
    <Tabs
      label="운영 설정 메뉴"
      className={styles.primaryTabs}
      value={view}
      onValueChange={(value) => onNavigate(value as SettingsView)}
      items={[
        {
          value: 'settings',
          label: '기본 설정',
          content: view === 'settings' && <OperationsSettings />,
        },
        {
          value: 'templates',
          label: '안내 템플릿',
          content: view === 'templates' && <Templates role={role} />,
        },
        { value: 'packages', label: '상품 관리', content: view === 'packages' && <Packages /> },
        {
          value: 'accounts',
          label: '직원 관리',
          content: view === 'accounts' && <StaffAccounts actorId={actorId} standalone />,
        },
      ]}
    />
  );
}

function OperationsSettings() {
  const settings = useSettings('operations');
  const [tab, setTab] = useState('neighborhoods');
  const [place, setPlace] = useState<Neighborhood>();
  const [bank, setBank] = useState<NonNullable<OperationsSettingsDTO['paymentInstructions']>>();
  const [policySection, setPolicySection] = useState<PolicySection>();
  const data = settings.data;
  return (
    <div className={styles.screen}>
      <PageHeading
        title="운영 설정"
        description="촬영 장소와 고객 준비 안내, 입금 계좌와 예약 기준을 관리합니다."
        actions={
          <>
            <SettingsHistory />
            <Button
              onClick={() =>
                setPlace({
                  id: '',
                  name: '',
                  meetingPlace: '',
                  mapUrl: null,
                  parkingNote: '',
                  parkingUrl: null,
                  hairPlace: '',
                  hairMapUrl: null,
                  curriculum: '',
                  active: true,
                })
              }
            >
              + 동네 추가
            </Button>
          </>
        }
      />
      {settings.error && (
        <Notice tone="error">
          {settings.error}
          <Button size="sm" variant="ghost" onClick={settings.retry}>
            다시 불러오기
          </Button>
        </Notice>
      )}
      {settings.success && <Notice tone="success">{settings.success}</Notice>}
      <Tabs
        label="기본 설정"
        value={tab}
        onValueChange={setTab}
        variant="flush"
        items={(
          [
            ['neighborhoods', '동네 · 장소'],
            ['notifications', '준비 안내'],
            ['account', '계좌'],
          ] as const
        ).map(([value, label]) => ({
          value,
          label,
          content:
            tab === value &&
            (!data ? (
              !settings.error && <Loading />
            ) : (
              <>
                {(tab === 'neighborhoods' || tab === 'account') && (
                  <div className={styles.cards}>
                    <Panel className={styles.productCard}>
                      <div className={styles.productHeading}>
                        <h2>입금 · 결제</h2>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setPolicySection('payment')}
                        >
                          편집
                        </Button>
                      </div>
                      <div className={styles.price}>
                        {data.paymentInstructions?.bankName ?? '미설정'}
                        <small>
                          {data.paymentInstructions?.accountNumber ?? '계좌를 등록해주세요'}
                        </small>
                      </div>
                      <div className={styles.facts}>
                        <InfoRow
                          label="예금주"
                          value={data.paymentInstructions?.accountHolder ?? '미설정'}
                        />
                        <InfoRow
                          label="입금 잠금"
                          value={`${data.policy.holdHours}시간 (촬영 ${data.policy.holdCutoffHours}시간 전까지)`}
                        />
                        <InfoRow label="미입금" value="만료 후 입금 확인 불가" />
                        <InfoRow label="확인" value="직원 · 입금자명" />
                      </div>
                    </Panel>
                    <Panel className={styles.productCard}>
                      <div className={styles.productHeading}>
                        <h2>일정 · 설문</h2>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setPolicySection('schedule')}
                        >
                          편집
                        </Button>
                      </div>
                      <div className={styles.price}>
                        {data.policy.slotTimes.map((time) => time.slice(0, 2)).join(' · ')}시
                        <small>촬영 시작 시간</small>
                      </div>
                      <div className={styles.facts}>
                        <InfoRow
                          label="노출 범위"
                          value={`내일부터 · ${data.policy.bookingHorizonWeeks}주`}
                        />
                        <InfoRow label="올데이" value="하루 4타임" />
                        <InfoRow
                          label="설문 마감"
                          value={`촬영 ${data.policy.surveyLeadDays}일 전`}
                        />
                        <InfoRow label="휴무" value="디렉터별 등록" />
                      </div>
                    </Panel>
                  </div>
                )}
                {tab === 'neighborhoods' && (
                  <>
                    <h2 className={styles.sectionTitle}>동네 · 만남 장소 · 제휴 헤어샵</h2>
                    {data.neighborhoods.length ? (
                      <div className={styles.tableWrap}>
                        <table aria-label="동네별 촬영 장소">
                          <thead>
                            <tr>
                              <th>동네</th>
                              <th>만남 장소</th>
                              <th>제휴 헤어샵</th>
                              <th>다음 장소 고르기</th>
                              <th>노출</th>
                              <th aria-label="편집" />
                            </tr>
                          </thead>
                          <tbody>
                            {data.neighborhoods.map((item) => (
                              <tr key={item.id}>
                                <th scope="row">{item.name}</th>
                                <td data-label="만남 장소">
                                  <div className={styles.placeDetail}>
                                    {item.meetingPlace}
                                    {item.mapUrl && (
                                      <a
                                        aria-label={`${item.name} 만남 장소 지도`}
                                        href={item.mapUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        지도 ↗
                                      </a>
                                    )}
                                  </div>
                                </td>
                                <td data-label="제휴 헤어샵">
                                  <div className={styles.placeDetail}>
                                    {item.hairPlace || '—'}
                                    {item.hairMapUrl && (
                                      <a
                                        aria-label={`${item.name} 헤어샵 지도`}
                                        href={item.hairMapUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                      >
                                        지도 ↗
                                      </a>
                                    )}
                                  </div>
                                </td>
                                <td data-label="다음 장소">{item.curriculum || '—'}</td>
                                <td data-label="노출">
                                  <Badge tone={item.active ? 'green' : 'neutral'}>
                                    {item.active ? '노출 중' : '숨김'}
                                  </Badge>
                                </td>
                                <td className={styles.rowAction}>
                                  <Button size="sm" variant="ghost" onClick={() => setPlace(item)}>
                                    편집
                                  </Button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <EmptyState title="등록된 동네가 없습니다" />
                    )}
                    <Notice>
                      디렉터가 촬영 설계에서 장소를 저장하면 고객 준비 화면에 표시됩니다.
                    </Notice>
                  </>
                )}
                {tab === 'notifications' && (
                  <GuideSettings data={data} busy={settings.busy} save={settings.save} />
                )}
              </>
            )),
        }))}
      />
      <Dialog
        open={Boolean(bank)}
        onOpenChange={(open) => {
          if (!open) setBank(undefined);
        }}
        title="입금 계좌 편집"
        actions={
          <Button
            loading={settings.busy}
            disabled={!bank?.bankName || !bank.accountNumber || !bank.accountHolder}
            onClick={async () => {
              if (bank && (await settings.save({ type: 'payment_instructions', value: bank })))
                setBank(undefined);
            }}
          >
            계좌 저장
          </Button>
        }
      >
        {bank && (
          <div className={styles.form}>
            {(['bankName', 'accountNumber', 'accountHolder'] as const).map((key, index) => (
              <TextField
                key={key}
                label={['은행', '계좌번호', '예금주'][index]!}
                value={bank[key]}
                onValueChange={(value) => setBank({ ...bank, [key]: value })}
              />
            ))}
          </div>
        )}
      </Dialog>
      {policySection && data && (
        <PolicyEditor
          key={policySection}
          section={policySection}
          data={data}
          busy={settings.busy}
          saveError={settings.error}
          save={settings.save}
          onClose={() => setPolicySection(undefined)}
          onEditBank={() => {
            setPolicySection(undefined);
            setBank(
              data.paymentInstructions ?? { bankName: '', accountNumber: '', accountHolder: '' },
            );
          }}
        />
      )}
      <Dialog
        open={Boolean(place)}
        onOpenChange={(open) => {
          if (!open) setPlace(undefined);
        }}
        title="동네 · 만남 장소 편집"
        actions={
          <Button
            loading={settings.busy}
            disabled={!place?.id || !place.name || !place.meetingPlace}
            onClick={async () => {
              if (place && (await settings.save({ type: 'neighborhood', value: place })))
                setPlace(undefined);
            }}
          >
            장소 저장
          </Button>
        }
      >
        {place && (
          <div className={styles.form}>
            {(
              [
                'id',
                'name',
                'meetingPlace',
                'mapUrl',
                'parkingNote',
                'parkingUrl',
                'hairPlace',
                'hairMapUrl',
                'curriculum',
              ] as const
            ).map((key, index) => (
              <TextField
                key={key}
                label={
                  [
                    '장소 ID',
                    '동네',
                    '만남 장소',
                    '지도 HTTPS 링크',
                    '주차 안내',
                    '주차 지도 HTTPS 링크',
                    '제휴 헤어샵',
                    '헤어샵 지도 HTTPS 링크',
                    '다음 장소 안내',
                  ][index]!
                }
                value={place[key] ?? ''}
                onValueChange={(value) => setPlace({ ...place, [key]: value })}
              />
            ))}
            <label>
              <input
                type="checkbox"
                checked={place.active}
                onChange={(e) => setPlace({ ...place, active: e.target.checked })}
              />{' '}
              고객 화면에 노출
            </label>
          </div>
        )}
      </Dialog>
    </div>
  );
}

function GuideSettings({
  data,
  busy,
  save,
}: {
  data: SettingsSectionsDTO['operations'];
  busy: boolean;
  save: ReturnType<typeof useSettings>['save'];
}) {
  const [guides, setGuides] = useState(data.preparationGuides);
  return (
    <Panel className={styles.guidePanel}>
      <h2>고객 준비 안내</h2>
      {guides.map((guide, index) => (
        <div className={styles.guideFields} key={guide.id}>
          <TextField
            label="제목"
            value={guide.title}
            onValueChange={(title) =>
              setGuides(guides.map((g, i) => (i === index ? { ...g, title } : g)))
            }
          />
          <TextArea
            label="안내 본문"
            value={guide.body}
            onValueChange={(body) =>
              setGuides(guides.map((g, i) => (i === index ? { ...g, body } : g)))
            }
          />
        </div>
      ))}
      <div className={styles.formActions}>
        <Button
          variant="secondary"
          onClick={() =>
            setGuides([
              ...guides,
              {
                id: crypto.randomUUID(),
                title: '새 준비 안내',
                summary: '',
                body: '',
                readAt: null,
              },
            ])
          }
        >
          + 준비 안내 추가
        </Button>
        <Button
          loading={busy}
          disabled={guides.some((g) => !g.title.trim() || !g.body.trim())}
          onClick={() => save({ type: 'preparation_guides', guides })}
        >
          안내 저장
        </Button>
      </div>
    </Panel>
  );
}
