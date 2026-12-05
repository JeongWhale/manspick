// 주문 하나의 수납·일정 상태에 맞춰 진행보드의 여섯 단계를 표시합니다.
import type { ShootSummary } from '@manspick/contracts';
import { Steps } from '@manspick/design-system/components';
import { BOARD_STAGE_LABELS } from '@manspick/domain';
import styles from './stage-progress.module.css';

const stageNames = BOARD_STAGE_LABELS.map((label) => label.split(' (')[0]!);

export function BookingProgress({
  boardStage,
  status,
}: Pick<ShootSummary, 'boardStage' | 'status'>) {
  const cancelled = status === 'cancelled';
  return (
    <section
      aria-label="촬영 진행 단계"
      className={styles.progress}
      data-pending={(!boardStage && !cancelled) || undefined}
    >
      <p className={styles.summary}>
        <strong>촬영 진행 단계</strong>
        {!boardStage && (
          <span>{cancelled ? '취소된 예약입니다.' : '1단계 예정 · 결제 완료 후 시작'}</span>
        )}
      </p>
      <Steps active={boardStage ?? 0} labels={stageNames} />
    </section>
  );
}
