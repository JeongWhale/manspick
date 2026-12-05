// 고객 정보와 선택한 주문의 상품·일정 및 운영 업무를 함께 보여줍니다.
import { useEffect, useState, type ReactNode } from 'react';
import { Badge, Button, Loading, Notice, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import {
  Dialog,
  InfoRow,
  SectionHeader,
  TextArea,
  TextField,
} from '@manspick/design-system/patterns';
import type { ShootDetail } from '@manspick/contracts';
import { money } from '@manspick/web/format';
import { ShootMessages } from './messages';
import { ShootSurvey } from './survey';
import { InternalMemo } from './internal-memo';
import { AssignmentDialog } from './assignment-dialog';
import { BookingHistory } from './booking-history';
import { BookingProgress } from './booking-progress';
import { BookingSchedule } from './booking-schedule';
import { BookingOperations } from './booking-operations';
import { PreparationEditor } from './preparation-editor';
import { InternalPhotos } from './internal-photos';
import { ShootHistoryButton } from './timeline';
import { koreaDate } from '@manspick/domain';
import { useShootDetail, type PerformAction } from './use-shoot-detail';
import styles from './shoot-detail.module.css';
import historyStyles from './booking-history.module.css';

type Props = {
  shoot: ShootDetail;
  busy: boolean;
  perform: PerformAction;
  onOpenPhotos: () => void;
};
type ActionProps = { shoot: ShootDetail; busy: boolean; perform: PerformAction };

function answer(value: unknown) {
  return (Array.isArray(value) ? value.join(' · ') : String(value ?? '')).trim() || '미입력';
}

export function ShootOverview(props: Props) {
  return (
    <OverviewContent
      {...props}
      wrapOrder={(order) => (
        <BookingHistory
          key={props.shoot.id}
          shootId={props.shoot.id}
          renderDetail={(id, onRead) => <ArchivedBooking key={id} id={id} onRead={onRead} />}
        >
          {order}
        </BookingHistory>
      )}
    />
  );
}

function ArchivedBooking({ id, onRead }: { id: string; onRead: (shoot: ShootDetail) => void }) {
  const { shoot, error, loading, success, busy, perform, reload, refresh } = useShootDetail(id);
  const [photosOpen, setPhotosOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  useEffect(() => {
    if (shoot) onRead(shoot);
  }, [shoot, onRead]);
  return (
    <div className={styles.stackSmall}>
      {error && <Notice tone="error">{error}</Notice>}
      {success && <Notice tone="success">{success}</Notice>}
      {!shoot ? (
        error ? (
          <Button size="sm" variant="secondary" loading={loading} onClick={reload}>
            촬영 다시 불러오기
          </Button>
        ) : (
          <Loading />
        )
      ) : photosOpen ? (
        <>
          <Button
            size="sm"
            variant="secondary"
            disabled={uploading}
            onClick={() => setPhotosOpen(false)}
          >
            촬영 정보로 돌아가기
          </Button>
          <InternalPhotos
            shoot={shoot}
            busy={busy}
            refresh={refresh}
            onUploadingChange={setUploading}
          />
        </>
      ) : (
        <OverviewContent
          shoot={shoot}
          busy={busy}
          perform={perform}
          onOpenPhotos={() => setPhotosOpen(true)}
          wrapOrder={(order) => (
            <section className={historyStyles.modalOrder} aria-label="주문 · 촬영">
              {order}
              <div>
                <ShootHistoryButton shoot={shoot} />
              </div>
            </section>
          )}
          compact
        />
      )}
    </div>
  );
}

function OverviewContent({
  shoot,
  busy,
  perform,
  onOpenPhotos,
  wrapOrder,
  compact,
}: Props & {
  wrapOrder: (order: ReactNode) => ReactNode;
  compact?: boolean;
}) {
  const [planOpen, setPlanOpen] = useState(false);
  const can = (capability: string) => shoot.capabilities.includes(capability);
  const answers = shoot.survey?.submittedAt ? shoot.survey.answers : {};
  const age = answer(answers.age);
  const guides = shoot.preparation?.guides ?? [];
  const basePayment = shoot.payments.find((payment) => payment.kind === 'base');
  const externalPayment = ['kmong', 'frip', 'soomgo', 'smartstore'].includes(
    basePayment?.channel ?? '',
  );
  return (
    <div className={styles.stack}>
      <div className={compact ? historyStyles.modalGrid : styles.profileGrid}>
        {wrapOrder(
          <>
            <div className={styles.orderHeading}>
              <div>
                <h3>{shoot.packageName}</h3>
                <p className={styles.packageDetails}>
                  {shoot.package.duration > 0 && <span>촬영 {shoot.package.duration}분</span>}
                  <span>의상 {shoot.package.outfits}벌</span>
                </p>
              </div>
              <div className={styles.orderPrice}>
                {shoot.paymentState === 'confirmed' && (
                  <Badge tone="green">{externalPayment ? '외부 플랫폼 결제' : '결제 완료'}</Badge>
                )}
                <strong>{money(shoot.totalAmount)}</strong>
              </div>
            </div>
            <BookingProgress boardStage={shoot.boardStage} status={shoot.status} />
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
                    .map(
                      (addon) => `${addon.name}${addon.quantity > 1 ? ` ×${addon.quantity}` : ''}`,
                    )
                    .join(' · ') || '없음'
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
            </div>
            <div className={styles.bookingTools}>
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<Icon name="image" size={16} />}
                onClick={onOpenPhotos}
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
          </>,
        )}
        <div className={styles.profileColumn}>
          <Panel className={styles.profilePanel} aria-label="기본 정보와 유저 설문 조사">
            <div className={styles.profileSection}>
              <div className={styles.sectionHeading}>
                <h2 className={styles.panelTitle}>
                  <Icon name="people" size={18} />
                  기본 정보
                </h2>
              </div>
              <InfoRow label="연락처" value={shoot.phone || '미입력'} />
              <InfoRow label="나이" value={/^\d+$/.test(age) ? `${age}세` : age} />
              <InfoRow label="직업" value={answer(answers.occupation)} />
              <InfoRow label="유입 경로" value={answer(answers.referral)} />
            </div>
            <ShootSurvey shoot={shoot} />
          </Panel>
          <InternalMemo key={shoot.id} shoot={shoot} busy={busy} perform={perform} />
        </div>
        <div className={styles.overviewGrid}>
          {(can('add_task') || can('enter_campaign')) && (
            <div className={styles.stack}>
              <BookingOperations shoot={shoot} busy={busy} perform={perform} />
            </div>
          )}
          <div className={styles.stack}>
            <ShootMessages shootId={shoot.id} />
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
