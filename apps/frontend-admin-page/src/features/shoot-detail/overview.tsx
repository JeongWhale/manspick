// 고객 정보와 선택한 주문의 상품·일정 및 운영 업무를 함께 보여줍니다.
import { useState } from 'react';
import { Badge, Button, Panel } from '@manspick/design-system/components';
import { Icon, type IconName } from '@manspick/design-system/icons';
import {
  Dialog,
  InfoRow,
  SectionHeader,
  TextArea,
  TextField,
} from '@manspick/design-system/patterns';
import type { ShootDetail } from '@manspick/contracts';
import type { ReactNode } from 'react';
import { money } from '@manspick/web/format';
import { ShootMessages } from './messages';
import { ShootSurvey } from './survey';
import { InternalMemo } from './internal-memo';
import { ShootRequests } from './requests';
import { ShootTimeline } from './timeline';
import { AssignmentDialog } from './assignment-dialog';
import { BookingHistory } from './booking-history';
import { BookingSchedule } from './booking-schedule';
import { BookingOperations } from './booking-operations';
import { PreparationEditor } from './preparation-editor';
import { koreaDate } from '@manspick/domain';
import type { PerformAction } from './use-shoot-detail';
import styles from './shoot-detail.module.css';

type Props = {
  shoot: ShootDetail;
  busy: boolean;
  perform: PerformAction;
  onTabChange: (tab: string) => void;
};
type ActionProps = { shoot: ShootDetail; busy: boolean; perform: PerformAction };

function answer(value: unknown) {
  return (Array.isArray(value) ? value.join(' · ') : String(value ?? '')).trim() || '미입력';
}

function Heading({ icon, title, extra }: { icon: IconName; title: string; extra?: ReactNode }) {
  return (
    <div className={styles.sectionHeading}>
      <h2 className={styles.panelTitle}>
        <Icon name={icon} size={18} />
        {title}
      </h2>
      {extra}
    </div>
  );
}

export function ShootOverview({ shoot, busy, perform, onTabChange }: Props) {
  const [planOpen, setPlanOpen] = useState(false);
  const can = (capability: string) => shoot.capabilities.includes(capability);
  const answers = shoot.survey?.submittedAt ? shoot.survey.answers : {};
  const age = answer(answers.age);
  const guides = shoot.preparation?.guides ?? [];
  const basePayment = shoot.payments.find((payment) => payment.kind === 'base');
  const externalPayment = ['kmong', 'frip', 'soomgo', 'smartstore'].includes(
    basePayment?.channel ?? '',
  );
  const paymentLabel =
    shoot.paymentState === 'confirmed'
      ? externalPayment
        ? '외부 플랫폼 결제'
        : '결제 완료'
      : basePayment?.channel === 'bank'
        ? '입금 확인 대기'
        : '결제 확인 대기';
  return (
    <div className={styles.stack}>
      <div className={styles.profileGrid}>
        <BookingHistory key={shoot.id} shootId={shoot.id} customerId={shoot.customerId}>
          <div className={styles.orderHeading}>
            <div>
              <h3>{shoot.packageName}</h3>
              <p className={styles.packageDetails}>
                {shoot.package.duration > 0 && <span>촬영 {shoot.package.duration}분</span>}
                <span>의상 {shoot.package.outfits}벌</span>
              </p>
            </div>
            <div className={styles.orderPrice}>
              <Badge tone={shoot.paymentState === 'confirmed' ? 'green' : 'amber'}>
                {paymentLabel}
              </Badge>
              <strong>{money(shoot.totalAmount)}</strong>
            </div>
          </div>
          <BookingSchedule shoot={shoot} busy={busy} perform={perform} embedded />
          <div className={styles.orderFacts}>
            <div className={styles.assignmentRow}>
              <InfoRow label="담당 디렉터" value={shoot.directorName ?? '배정 대기'} />
              {can('assign_staff') && (
                <AssignmentDialog shoot={shoot} busy={busy} perform={perform} />
              )}
            </div>
            {shoot.createdAt && (
              <InfoRow
                label="예약일"
                value={
                  <time dateTime={shoot.createdAt}>{koreaDate(new Date(shoot.createdAt))}</time>
                }
              />
            )}
            <InfoRow
              label="부가서비스"
              value={
                shoot.addons
                  .map((addon) => `${addon.name}${addon.quantity > 1 ? ` ×${addon.quantity}` : ''}`)
                  .join(' · ') || '없음'
              }
            />
          </div>
          {can('confirm_payment') &&
            shoot.payments
              .filter((payment) => payment.kind === 'base' && payment.state === 'pending')
              .map((payment) => (
                <div className={styles.paymentRow} key={payment.id}>
                  <span>
                    {money(payment.amount)} · {payment.depositor || '입금자 미입력'}
                  </span>
                  <Button
                    size="sm"
                    loading={busy}
                    onClick={() => perform({ type: 'confirm_payment', paymentId: payment.id })}
                  >
                    입금 확인 · 확정
                  </Button>
                </div>
              ))}
          {can('release_hold') && shoot.holdExpiresAt && shoot.paymentState === 'pending' && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => perform({ type: 'release_hold' })}
            >
              예약 잠금 해제
            </Button>
          )}
          <div className={styles.bookingTools}>
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Icon name="image" size={16} />}
              onClick={() => onTabChange('photos')}
            >
              예약 내부 사진
            </Button>
            {can('save_preparation') && (
              <PreparationEditor shoot={shoot} busy={busy} perform={perform} />
            )}
            {can('share_plan') && (
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<Icon name="solar/document-text-bold" size={16} />}
                onClick={() => setPlanOpen(true)}
              >
                촬영 설계 편집 · 공유
              </Button>
            )}
          </div>
        </BookingHistory>
        <div className={styles.profileColumn}>
          <Panel className={styles.profilePanel} aria-label="기본 정보와 유저 설문 조사">
            <div className={styles.profileSection}>
              <Heading icon="people" title="기본 정보" />
              <InfoRow label="연락처" value={shoot.phoneMasked || '미입력'} />
              <InfoRow label="나이" value={/^\d+$/.test(age) ? `${age}세` : age} />
              <InfoRow label="직업" value={answer(answers.occupation)} />
              <InfoRow label="유입 경로" value={answer(answers.referral)} />
            </div>
            <ShootSurvey shoot={shoot} />
          </Panel>
          <InternalMemo key={shoot.id} shoot={shoot} busy={busy} perform={perform} />
        </div>
        <div className={styles.overviewGrid}>
          <div className={styles.stack}>
            <Panel
              className={`${styles.summaryPanel} ${shoot.pendingRequests > 0 ? styles.attentionPanel : ''}`}
            >
              <Heading
                icon="solar/document-text-bold"
                title="고객 요청"
                extra={
                  <Badge tone={shoot.pendingRequests > 0 ? 'amber' : 'neutral'}>
                    {shoot.pendingRequests}건
                  </Badge>
                }
              />
              <InfoRow
                label="안내 확인"
                value={
                  guides.length
                    ? `${guides.length}종 중 ${guides.filter((guide) => guide.readAt).length}종 확인`
                    : '등록된 안내 없음'
                }
              />
              {shoot.pendingRequests > 0 && (
                <ShootRequests shoot={shoot} busy={busy} perform={perform} compact />
              )}
            </Panel>
            {(can('add_task') || can('enter_campaign')) && (
              <BookingOperations shoot={shoot} busy={busy} perform={perform} />
            )}
          </div>
          <div className={styles.stack}>
            <ShootMessages shootId={shoot.id} />
            <ShootTimeline shoot={shoot} />
          </div>
        </div>
      </div>
      <Dialog open={planOpen} onOpenChange={setPlanOpen} title="고객 촬영 설계">
        <PlanEditor shoot={shoot} busy={busy} perform={perform} />
      </Dialog>
    </div>
  );
}

export function PlanEditor({ shoot, busy, perform }: ActionProps) {
  const [concept, setConcept] = useState(shoot.plan?.concept ?? '');
  const [outfits, setOutfits] = useState(shoot.plan?.outfits ?? '');
  const [note, setNote] = useState(shoot.plan?.note ?? '');
  return (
    <Panel className={styles.stack}>
      <SectionHeader heading="h3" eyebrow="SHOOT PLAN" title="고객에게 전할 촬영 설계" />
      <TextField
        label="촬영 컨셉"
        placeholder="분위기와 표현 방향"
        value={concept}
        onValueChange={setConcept}
        disabled={busy}
      />
      <TextArea
        label="의상별 제안"
        placeholder="의상 구성과 매칭 제안"
        value={outfits}
        onValueChange={setOutfits}
        disabled={busy}
      />
      <TextArea
        label="고객 공개 메모"
        placeholder="준비물과 함께 전할 내용"
        value={note}
        onValueChange={setNote}
        disabled={busy}
      />
      <div className={styles.row}>
        <Button
          size="md"
          loading={busy}
          disabled={!concept.trim()}
          onClick={() => perform({ type: 'share_plan', concept, outfits, note })}
        >
          고객에게 설계 공유
        </Button>
      </div>
      <p className={styles.caption}>
        공유 즉시 고객 준비 화면에 표시됩니다. 실제 알림톡은 발송되지 않습니다.
      </p>
    </Panel>
  );
}
