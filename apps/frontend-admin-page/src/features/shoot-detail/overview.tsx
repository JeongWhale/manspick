// 고객 정보와 선택한 주문의 상품·일정 및 운영 업무를 함께 보여줍니다.
import { useEffect, useState } from 'react';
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
import { ShootMemo } from './internal-memo';
import { AssignmentDialog } from './assignment-dialog';
import { BookingHistory } from './booking-history';
import { BookingProgress } from './booking-progress';
import { BookingSchedule } from './booking-schedule';
import { BookingCampaign } from './booking-operations';
import { PreparationEditor } from './preparation-editor';
import { InternalPhotos } from './internal-photos';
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

export function ShootOverview({ shoot, busy, perform, onOpenPhotos }: Props) {
  const answers = shoot.survey?.submittedAt ? shoot.survey.answers : {};
  const age = answer(answers.age);
  return (
    <div className={styles.profileGrid}>
      <div className={styles.bookingColumn}>
        <BookingHistory
          key={shoot.id}
          shootId={shoot.id}
          renderDetail={(id, onRead) => <ArchivedBooking key={id} id={id} onRead={onRead} />}
        >
          <BookingOrderDetails
            shoot={shoot}
            busy={busy}
            perform={perform}
            onOpenPhotos={onOpenPhotos}
          />
        </BookingHistory>
        <ShootMemo key={shoot.id} shoot={shoot} busy={busy} perform={perform} />
      </div>
      <section className={styles.profileColumn} aria-label="고객 정보">
        <Panel className={styles.profilePanel}>
          <h2 className={styles.panelTitle}>기본 정보</h2>
          <div className={styles.profileSection}>
            <InfoRow label="연락처" value={shoot.phone || '미입력'} />
            <InfoRow label="나이" value={/^\d+$/.test(age) ? `${age}세` : age} />
            <InfoRow label="직업" value={answer(answers.occupation)} />
            <InfoRow label="유입 경로" value={answer(answers.referral)} />
          </div>
        </Panel>
        <ShootSurvey shoot={shoot} />
      </section>
      <div className={styles.overviewGrid}>
        <BookingCampaign shoot={shoot} busy={busy} perform={perform} />
        <ShootMessages key={shoot.id} shoot={shoot} />
      </div>
    </div>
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
        <section className={historyStyles.modalOrder} aria-label="주문 · 촬영">
          <BookingOrderDetails
            shoot={shoot}
            busy={busy}
            perform={perform}
            onOpenPhotos={() => setPhotosOpen(true)}
          />
        </section>
      )}
    </div>
  );
}

const platformNames: Record<string, string> = {
  kmong: '크몽',
  frip: '프립',
  soomgo: '숨고',
  smartstore: '스마트스토어',
};

// 공개 경로로 접수된 플랫폼 주문을 직원이 확인한 뒤 결제를 확정합니다.
function PaymentConfirmation({ shoot, busy, perform }: ActionProps) {
  const [open, setOpen] = useState(false);
  const base = shoot.payments.find((payment) => payment.kind === 'base');
  const platform = platformNames[base?.channel ?? ''] ?? '플랫폼';
  async function confirm() {
    if (await perform({ type: 'confirm_platform_payment' })) setOpen(false);
  }
  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        aria-haspopup="dialog"
        disabled={busy}
        onClick={() => setOpen(true)}
      >
        결제 확인
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={`${platform} 주문의 결제를 확인하셨나요?`}
        description={`${platform}에서 ${shoot.customerName}님의 주문과 결제 금액 ${money(base?.amount ?? shoot.totalAmount)}을 확인한 뒤 확정해주세요. 확정하면 담당자 알림과 고객 안내가 시작됩니다.`}
        actions={
          <Button loading={busy} onClick={() => void confirm()}>
            결제 확정
          </Button>
        }
      />
    </>
  );
}

function BookingOrderDetails({ shoot, busy, perform, onOpenPhotos }: Props) {
  const [planOpen, setPlanOpen] = useState(false);
  const can = (capability: string) => shoot.capabilities.includes(capability);
  const guides = shoot.preparation?.guides ?? [];
  const basePayment = shoot.payments.find((payment) => payment.kind === 'base');
  const externalPayment = ['kmong', 'frip', 'soomgo', 'smartstore'].includes(
    basePayment?.channel ?? '',
  );
  return (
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
          {shoot.paymentState === 'pending' && <Badge tone="amber">결제 확인 대기</Badge>}
          <strong>{money(shoot.totalAmount)}</strong>
          {can('confirm_platform_payment') && (
            <PaymentConfirmation shoot={shoot} busy={busy} perform={perform} />
          )}
        </div>
      </div>
      <BookingProgress boardStage={shoot.boardStage} status={shoot.status} />
      <BookingSchedule shoot={shoot} busy={busy} perform={perform} embedded />
      <div className={styles.orderFacts}>
        <div className={styles.assignmentRow}>
          <InfoRow label="담당 디렉터" value={shoot.directorName ?? '배정 대기'} />
          {can('assign_staff') && <AssignmentDialog shoot={shoot} busy={busy} perform={perform} />}
        </div>
        {shoot.createdAt && (
          <InfoRow
            label="예약일"
            value={<time dateTime={shoot.createdAt}>{koreaDate(new Date(shoot.createdAt))}</time>}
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
      <Dialog open={planOpen} onOpenChange={setPlanOpen} title="고객 촬영 설계">
        <PlanEditor shoot={shoot} busy={busy} perform={perform} />
      </Dialog>
    </>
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
