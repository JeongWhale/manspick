// 카드에 표시된 단계를 서버에서 확인하고 완료 이력을 저장합니다.
import type { ShootAction } from '@manspick/contracts';
import { action } from '@manspick/web/client';

export function advanceBoardStage(shootId: string, fromStage: 4 | 5) {
  return action(shootId, { type: 'advance_board_stage', fromStage } satisfies ShootAction, true);
}
