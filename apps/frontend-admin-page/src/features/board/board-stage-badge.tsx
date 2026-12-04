// 진행 보드와 고객 상세에 같은 단계 이름과 색을 표시합니다.
import type { ShootBoardRowDTO } from '@manspick/contracts';
import { StageBadge } from '@manspick/design-system/components';
import { BOARD_STAGE_LABELS } from '@manspick/domain';

const stageTones = ['neutral', 'blue', 'amber', 'purple', 'pink', 'green'] as const;

export function BoardStageBadge({
  stage,
  className,
}: {
  stage: ShootBoardRowDTO['boardStage'];
  className?: string;
}) {
  if (!stage) return null;
  return (
    <StageBadge
      stage={stage}
      tone={stageTones[stage - 1]}
      label={BOARD_STAGE_LABELS[stage - 1]!.split(' (')[0]!}
      className={className}
    />
  );
}
