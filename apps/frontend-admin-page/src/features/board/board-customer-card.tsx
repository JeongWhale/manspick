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

const noticeDescriptions = {
  '일정 선택': '설문 제출 후 담당 디렉터가 ‘내 스케줄’에서 촬영 일정을 확정할 수 있습니다.',
  '설문 요청 알림':
    '보드에서 설문 요청 알림을 보내는 기능은 준비 중입니다. 지금은 카카오채널에서 고객에게 설문 작성을 요청해 주세요.',
};

export function BoardCustomerCard({
  shoot,
  onRefresh,
  children,
}: {
  shoot: ShootBoardRowDTO;
  onRefresh?: () => void;
  children: ReactNode;
}) {
  const [notice, setNotice] = useState<keyof typeof noticeDescriptions | null>(null);
  const [confirmingStage, setConfirmingStage] = useState<4 | 5 | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const stage = shoot.boardStage;
  const preparing = stage === 1 || stage === 2;
  const needsSchedule = preparing && (!shoot.startsAt || !shoot.directorName);
  const needsReminder = preparing && !shoot.profileSubmitted;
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
      {(needsSchedule || needsReminder || (milestone && onRefresh)) && (
        <div className={styles.cardActions}>
          {needsSchedule && (
            <Button
              {...cardButton}
              trailingIcon={<Icon name="calendar" size={14} />}
              aria-haspopup="dialog"
              onClick={() => setNotice('일정 선택')}
            >
              일정 선택
            </Button>
          )}
          {needsReminder && (
            <Button
              {...cardButton}
              trailingIcon={<Icon name="bell" size={14} />}
              aria-haspopup="dialog"
              onClick={() => setNotice('설문 요청 알림')}
            >
              설문 요청 알림
            </Button>
          )}
          {milestone && onRefresh && (
            <Button
              {...cardButton}
              aria-haspopup="dialog"
              loading={saving}
              onClick={() => setConfirmingStage(stage)}
            >
              {stage === 4 ? '보정 전달 완료' : '후기 및 설문 완료'}
            </Button>
          )}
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
          onOpenChange={(open) => {
            if (!open) setConfirmingStage(null);
          }}
          title={
            stage === 4
              ? `${shoot.customerName}님께 보정본을 전달하셨나요?`
              : `${shoot.customerName}님의 후기 작성과 설문 제출을 모두 확인하셨나요?`
          }
          description={
            stage === 4
              ? '‘예’를 선택하면 카드가 ‘보정 및 전달 완료’ 단계로 이동합니다.'
              : '‘예’를 선택하면 카드가 ‘후기 및 설문 완료’ 단계로 이동합니다.'
          }
          className={styles.boardDialog}
          actions={
            <div className={styles.confirmActions}>
              <Button
                variant="secondary"
                size="md"
                disabled={saving}
                onClick={() => setConfirmingStage(null)}
              >
                아니오
              </Button>
              <Button size="md" loading={saving} onClick={advance}>
                예
              </Button>
            </div>
          }
        >
          {null}
        </Dialog>
      )}
      {(needsSchedule || needsReminder) && (
        <Dialog
          open={notice !== null}
          onOpenChange={(open) => {
            if (!open) setNotice(null);
          }}
          title={notice ?? ''}
          description={notice ? noticeDescriptions[notice] : undefined}
          className={styles.boardDialog}
          actions={
            <Button size="md" className={styles.noticeConfirm} onClick={() => setNotice(null)}>
              {notice === '일정 선택' ? '개발중입니다.' : '확인'}
            </Button>
          }
        >
          {null}
        </Dialog>
      )}
    </article>
  );
}
