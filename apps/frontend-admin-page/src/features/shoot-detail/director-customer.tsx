// 디렉터 고객 정보(Figma A3): 예약·결제·설문 요약과 메모를 탭으로 묶고, 전화·카톡·현장 체크리스트로 바로 이어줍니다.
import { useState, useSyncExternalStore } from 'react';
import type { ShootDetail } from '@manspick/contracts';
import { Button, ButtonLink, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { InfoRow, StickyActionBar, Tabs, type TabItem } from '@manspick/design-system/patterns';
import { dateTime, money } from '@manspick/web/format';
import { BoardStageBadge } from '../board/board-stage-badge';
import { shootHref, viewHref } from '../workspace/model';
import { BookingProgress } from './booking-progress';
import { ShootMemo } from './internal-memo';
import { ShootOverview } from './overview';
import { ShootHeaderActions } from './shoot-header-actions';
import { ShootSurvey } from './survey';
import type { PerformAction } from './use-shoot-detail';
import styles from './director-customer.module.css';

type Tab = 'summary' | 'survey' | 'plan' | 'records';

const wideQuery = '(min-width: 1024px)';

function subscribeToWidth(notify: () => void) {
  const media = window.matchMedia(wideQuery);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
}

/** PC 배치(왼쪽 예약 정보 고정)를 쓸지 정합니다. 같은 컴포넌트를 두 번 그리지 않으려고 CSS 대신 화면 너비를 읽습니다. */
function useWide() {
  return useSyncExternalStore(
    subscribeToWidth,
    () => window.matchMedia(wideQuery).matches,
    () => false,
  );
}

function answer(value: unknown) {
  return (Array.isArray(value) ? value.join(' · ') : String(value ?? '')).trim() || '미입력';
}

/** "12/16 (수) 13:00" 형식에서 날짜만 남깁니다. */
function shortDate(value: string) {
  const text = dateTime(value, 'compact');
  return text.slice(0, text.lastIndexOf(' '));
}

function BookingCard({ shoot }: { shoot: ShootDetail }) {
  const end =
    shoot.startsAt && shoot.package.duration > 0
      ? new Date(Date.parse(shoot.startsAt) + shoot.package.duration * 60_000).toISOString()
      : null;
  const endTime = end ? dateTime(end, 'compact').split(' ').at(-1) : '';
  return (
    <Panel className={styles.card} aria-labelledby="booking-card-title">
      <h2 id="booking-card-title">예약 정보</h2>
      <InfoRow
        label="촬영 일시"
        value={
          shoot.startsAt
            ? `${dateTime(shoot.startsAt, 'compact')}${endTime ? ` – ${endTime}` : ''}`
            : '일정 확정 전'
        }
      />
      <InfoRow label="패키지" value={shoot.packageName} />
      <InfoRow
        label="추가 옵션"
        value={shoot.addons.map((addon) => addon.name).join(', ') || '없음'}
      />
      <InfoRow
        label="만나는 곳"
        value={
          shoot.confirmedSchedule?.location || shoot.preparation?.location.meetingPlace || '확정 전'
        }
      />
      <InfoRow label="연락처" value={shoot.phone || shoot.phoneMasked || '미입력'} />
      <InfoRow label="담당" value={shoot.directorName ?? '배정 대기'} />
    </Panel>
  );
}

function PaymentCard({ shoot }: { shoot: ShootDetail }) {
  const base = shoot.payments.find((payment) => payment.kind === 'base');
  const external = ['kmong', 'frip', 'soomgo', 'smartstore'].includes(base?.channel ?? '');
  const confirmed = shoot.paymentState === 'confirmed';
  return (
    <Panel className={styles.card} aria-labelledby="payment-card-title">
      <header className={styles.cardHeader}>
        <h2 id="payment-card-title">결제</h2>
        <span className={styles.chip} data-tone={confirmed ? 'success' : undefined}>
          {confirmed ? (external ? '외부 플랫폼 결제' : '결제 완료') : '결제 확인 중'}
        </span>
      </header>
      <InfoRow label="결제 금액" value={money(shoot.totalAmount)} />
      <InfoRow label="결제일" value={base?.confirmedAt ? shortDate(base.confirmedAt) : '확인 전'} />
    </Panel>
  );
}

function SurveySummary({ shoot, onOpen }: { shoot: ShootDetail; onOpen: () => void }) {
  const answers = shoot.survey?.submittedAt ? shoot.survey.answers : undefined;
  return (
    <Panel className={styles.card} aria-labelledby="survey-summary-title">
      <header className={styles.cardHeader}>
        <h2 id="survey-summary-title">
          사전 설문
          <span>
            {shoot.survey?.submittedAt
              ? ` · 제출 ${shortDate(shoot.survey.submittedAt)}`
              : ' · 미제출'}
          </span>
        </h2>
        <button type="button" className={styles.more} onClick={onOpen}>
          전체 보기
        </button>
      </header>
      {answers ? (
        <dl className={styles.qa}>
          {[
            ['촬영 목적', answers.purposes],
            ['원하는 스타일', answers.style],
            ['촬영 고민', answers.concerns],
          ].map(([question, value]) => (
            <div key={question as string}>
              <dt>{question as string}</dt>
              <dd>{answer(value)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className={styles.muted}>고객이 아직 사전 설문을 제출하지 않았어요.</p>
      )}
    </Panel>
  );
}

function PlanSummary({ shoot }: { shoot: ShootDetail }) {
  return (
    <Panel className={styles.card} aria-labelledby="plan-summary-title">
      <header className={styles.cardHeader}>
        <h2 id="plan-summary-title">
          촬영 설계
          <span>
            {shoot.plan?.sharedAt ? ` · 공유 ${shortDate(shoot.plan.sharedAt)}` : ' · 미공유'}
          </span>
        </h2>
        <ButtonLink size="sm" href={shootHref(shoot, 'manage')}>
          쓰기
        </ButtonLink>
      </header>
      <dl className={styles.qa}>
        <div>
          <dt>콘셉트</dt>
          <dd>{shoot.plan?.concept || '아직 작성하지 않았어요.'}</dd>
        </div>
        <div>
          <dt>의상</dt>
          <dd>{shoot.plan?.outfits || `${shoot.package.outfits}벌 · 코디 제안 작성 전`}</dd>
        </div>
        {shoot.plan?.note && (
          <div>
            <dt>메모</dt>
            <dd>{shoot.plan.note}</dd>
          </div>
        )}
      </dl>
    </Panel>
  );
}

export function DirectorCustomer({
  shoot,
  busy,
  perform,
  onOpenPhotos,
  heading: Heading = 'h1',
}: {
  shoot: ShootDetail;
  busy: boolean;
  perform: PerformAction;
  onOpenPhotos: () => void;
  heading?: 'h1' | 'h2';
}) {
  const wide = useWide();
  const [requested, setTab] = useState<Tab>('summary');
  const tab = wide && requested === 'summary' ? 'survey' : requested;
  const canField = shoot.capabilities.includes('save_field_checklist');
  const memo = <ShootMemo key={shoot.id} shoot={shoot} busy={busy} perform={perform} />;
  const items: TabItem[] = [
    ...(wide
      ? []
      : [
          {
            value: 'summary',
            label: '요약',
            content: tab === 'summary' && (
              <div className={styles.stack}>
                <BookingCard shoot={shoot} />
                <PaymentCard shoot={shoot} />
                <SurveySummary shoot={shoot} onOpen={() => setTab('survey')} />
                {memo}
              </div>
            ),
          },
        ]),
    {
      value: 'survey',
      label: wide ? '사전 설문' : '설문',
      content: tab === 'survey' && <ShootSurvey shoot={shoot} />,
    },
    { value: 'plan', label: '촬영 설계', content: tab === 'plan' && <PlanSummary shoot={shoot} /> },
    {
      value: 'records',
      label: '기록',
      content: tab === 'records' && (
        <div className={styles.stack}>
          <ShootHeaderActions shoot={shoot} />
          <ShootOverview shoot={shoot} busy={busy} perform={perform} onOpenPhotos={onOpenPhotos} />
        </div>
      ),
    },
  ];

  return (
    <div className={styles.customer}>
      <nav className={styles.breadcrumb} aria-label="위치">
        <a href={viewHref('my-schedule')}>
          <Icon name="back" size={18} />내 고객
        </a>
        <span aria-hidden="true">/</span>
        <span>{shoot.customerName}</span>
      </nav>
      <header className={styles.profile}>
        <span className={styles.avatar} aria-hidden="true">
          {shoot.customerName.slice(0, 1)}
        </span>
        <div className={styles.identity}>
          <div className={styles.nameRow}>
            <Heading>{shoot.customerName}</Heading>
            <BoardStageBadge stage={shoot.boardStage ?? null} />
          </div>
          <p>
            {shoot.phoneMasked}
            {' · '}
            {shortDate(shoot.createdAt)} 예약
          </p>
        </div>
        <div className={styles.quick}>
          {shoot.phone && (
            <ButtonLink href={`tel:${shoot.phone.replace(/[^\d+]/g, '')}`} size="md">
              <Icon name="solar/chat-round-call-bold" size={18} />
              전화하기
            </ButtonLink>
          )}
          <Button
            variant="kakao"
            size="md"
            leadingIcon={<Icon name="ri/kakao-talk-fill" size={18} />}
            onClick={() => setTab('records')}
          >
            카톡 보내기
          </Button>
          {wide && canField && (
            <ButtonLink href={shootHref(shoot, 'field')} variant="primary" size="md">
              현장 체크리스트
            </ButtonLink>
          )}
        </div>
      </header>
      {wide && <BookingProgress boardStage={shoot.boardStage} status={shoot.status} />}
      <div className={styles.layout}>
        {wide && (
          <aside className={styles.side} aria-label="예약 요약">
            <BookingCard shoot={shoot} />
            <PaymentCard shoot={shoot} />
          </aside>
        )}
        <div className={styles.main}>
          <Tabs
            label="고객 정보"
            variant="flush"
            items={items}
            value={tab}
            onValueChange={(value) => setTab(value as Tab)}
          />
          {wide && tab !== 'records' && (
            <div className={styles.bottomCards}>
              {tab !== 'plan' && <PlanSummary shoot={shoot} />}
              {memo}
            </div>
          )}
        </div>
      </div>
      {!wide && (
        <StickyActionBar className={styles.sticky}>
          <ButtonLink href={shootHref(shoot, 'manage')} size="lg" fullWidth>
            촬영 설계 쓰기
          </ButtonLink>
          {canField && (
            <ButtonLink href={shootHref(shoot, 'field')} variant="primary" size="lg" fullWidth>
              현장 체크리스트
            </ButtonLink>
          )}
        </StickyActionBar>
      )}
    </div>
  );
}
