// 고객 요약 아래에 현재 단계에서 가능한 동작을 표시합니다.
import { useState, type ReactNode } from 'react';
import type { ShootBoardRowDTO } from '@manspick/contracts';
import { Button } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { Dialog } from '@manspick/design-system/patterns';
import { advanceBoardStage } from './advance-board-stage';
import styles from './customer-board.module.css';

const cardButton = {
  variant: 'secondary',
  size: 'sm',
  trailingIcon: <Icon name="solar/arrow-right-linear" size={14} />,
} as const;

export function BoardCustomerCard({
  shoot,
  onRefresh,
  children,
}: {
  shoot: ShootBoardRowDTO;
  onRefresh?: () => void;
  children: ReactNode;
}) {
  const [confirmingStage, setConfirmingStage] = useState<4 | 5 | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const stage = shoot.boardStage;
  const milestone = stage === 4 || stage === 5;

  async function advance() {
    if (!milestone || confirmingStage !== stage || !onRefresh || saving) return;
    setSaving(true);
    setError('');
    try {
      await advanceBoardStage(shoot.id, stage);
      onRefresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '단계를 변경하지 못했습니다.');
    } finally {
      setConfirmingStage(null);
      setSaving(false);
    }
  }

  return (
    <article aria-label={shoot.customerName} className={styles.customerCard}>
      {children}
      {milestone && onRefresh && (
        <div className={styles.cardActions}>
          <Button
            {...cardButton}
            aria-haspopup="dialog"
            loading={saving}
            onClick={() => setConfirmingStage(stage)}
          >
            {stage === 4 ? '보정 전달 완료' : '후기 및 설문 완료'}
          </Button>
          {error && (
            <>
              <p role="alert" className={styles.actionError}>
                {error}
              </p>
              <Button {...cardButton} onClick={onRefresh}>
                보드 새로고침
              </Button>
            </>
          )}
        </div>
      )}
      {milestone && onRefresh && (
        <Dialog
          open={confirmingStage === stage}
          presentation="confirmation"
          onOpenChange={(open) => {
            if (!open) setConfirmingStage(null);
          }}
          title={
            stage === 4
              ? `${shoot.customerName}님께 보정본을 전달하셨나요?`
              : `${shoot.customerName}님의 후기 작성과 설문 제출을 모두 확인하셨나요?`
          }
          className={styles.boardDialog}
          actions={
            <div className={styles.confirmActions}>
              <Button size="md" loading={saving} onClick={advance}>
                예
              </Button>
              <Button
                variant="secondary"
                size="md"
                disabled={saving}
                onClick={() => setConfirmingStage(null)}
              >
                아니오
              </Button>
            </div>
          }
        />
      )}
    </article>
  );
}
