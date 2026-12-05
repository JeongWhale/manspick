// 예약의 현재 단계를 먼저 보여주고 전체 촬영 순서는 펼쳐서 확인합니다.
import type { ShootSummary } from '@manspick/contracts';
import { Accordion, Steps } from '@manspick/design-system/components';
import { BOARD_STAGE_LABELS } from '@manspick/domain';
import styles from './stage-progress.module.css';

const stageNames = BOARD_STAGE_LABELS.map((label) => label.split(' (')[0]!);

export function BookingProgress({
  boardStage,
  status,
}: Pick<ShootSummary, 'boardStage' | 'status'>) {
  const currentStage = status === 'cancelled' ? null : boardStage;
  const currentLabel = currentStage
    ? `${currentStage}단계 · ${stageNames[currentStage - 1]}`
    : status === 'cancelled'
      ? '취소된 예약입니다.'
      : '1단계 예정 · 결제 완료 후 시작';
  return (
    <section
      aria-label="촬영 진행 단계"
      className={styles.progress}
      data-pending={(!currentStage && status !== 'cancelled') || undefined}
    >
      <Accordion
        className={styles.disclosure}
        title={
          <span className={styles.summary}>
            <span className={styles.current}>
              <span>현재 단계</span>
              <strong>{currentLabel}</strong>
            </span>
            <span className={styles.expand}>전체 단계</span>
          </span>
        }
      >
        <Steps active={currentStage ?? 0} labels={stageNames} />
      </Accordion>
    </section>
  );
}
