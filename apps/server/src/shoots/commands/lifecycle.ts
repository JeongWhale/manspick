// 촬영 상태 변경과 내부 메모, 예약 취소 처리를 준비합니다.
import { assertTransition, DomainError, statusInRange } from '@manspick/domain';
import type { ShootStatus, StaffRole } from '@manspick/domain';
import { first, statement } from '../../database/statements.ts';
import { requiredText } from '../../http/input.ts';
import { id } from '../../security/crypto.ts';
import { operator, director } from '../../security/permissions.ts';
import { basePaymentState, boardStageSql, scheduledStart } from '../access.ts';
import type { CommandContext, PreparedCommand } from './types.ts';

export function prepareBoardAdvance(context: CommandContext): PreparedCommand | null {
  operator(context.actor);
  const { fromStage } = context.body;
  if (fromStage !== 4 && fromStage !== 5)
    throw new DomainError('INVALID_INPUT', '완료할 촬영 단계를 확인해주세요.');
  const delivery = fromStage === 4;
  const status = delivery ? 'delivered' : 'review_confirmed';
  if (context.shoot.status === status) return null;
  const reason = delivery ? '보정 전달 완료' : '후기 및 설문 완료';
  assertTransition(context.shoot.status, status, context.actor.role as StaffRole, reason);
  return {
    to: status,
    reason,
    statements: [],
    condition: {
      sql: `EXISTS(SELECT 1 FROM (
        SELECT s.id,s.status,${basePaymentState} AS payment_state,${scheduledStart} AS scheduled_at
        FROM shoots s WHERE s.id=?
      ) booking WHERE ${boardStageSql("date('now','+09:00')")}=?
        AND (scheduled_at IS NOT NULL OR NOT EXISTS(
          SELECT 1 FROM booking_time_options t WHERE t.booking_id=booking.id
        )))`,
      values: [context.shootId, fromStage],
    },
  };
}

export async function prepareLifecycle(
  type: string,
  context: CommandContext,
): Promise<PreparedCommand | null> {
  const { env, actor, shoot, shootId, body, now } = context;
  const statements: D1PreparedStatement[] = [];
  let to: ShootStatus = context.shoot.status;
  let reason = '';
  switch (type) {
    case 'change_status': {
      if (actor.kind !== 'staff')
        throw new DomainError('FORBIDDEN', '직원 권한이 필요합니다.', 403);
      to = requiredText(body, 'status', 40) as ShootStatus;
      if (
        statusInRange(to, 'preparing', 'follow_up') &&
        !shoot.starts_at &&
        (await first(env, 'SELECT 1 FROM booking_time_options WHERE booking_id=?', shootId))
      )
        throw new DomainError(
          'CONFIRM_SCHEDULE_FIRST',
          '담당 디렉터가 희망 일정 중 하나를 먼저 확정해주세요.',
          409,
        );
      if (to === 'cancelled')
        throw new DomainError('USE_CANCEL', '취소 동작에서 사유를 입력해주세요.');
      reason = typeof body.reason === 'string' ? body.reason.slice(0, 1000) : '';
      assertTransition(shoot.status, to, actor.role as StaffRole, reason);
      if (to === shoot.status) return null;
      reason ||= '정상 상태 진행';
      break;
    }
    case 'note': {
      director(actor);
      const text = requiredText(body, 'text', 4000);
      statements.push(
        statement(
          env,
          'INSERT INTO notes(id,shoot_id,text,author_id) VALUES(?,?,?,?)',
          context.noteId ?? id(),
          shootId,
          text,
          actor.id,
        ),
      );
      reason = '촬영 메모 추가';
      break;
    }
    case 'cancel': {
      operator(actor);
      reason = requiredText(body, 'reason', 1000);
      to = 'cancelled';
      statements.push(statement(env, 'DELETE FROM slots WHERE shoot_id=?', shootId));
      statements.push(
        statement(
          env,
          'UPDATE shoots SET cancelled_at=?,cancelled_reason=?,director_id=NULL WHERE id=?',
          now,
          reason,
          shootId,
        ),
      );
      statements.push(
        statement(
          env,
          "UPDATE notifications SET state='cancelled' WHERE shoot_id=? AND state='local_pending'",
          shootId,
        ),
      );
      statements.push(
        statement(
          env,
          "UPDATE payments SET state='released',held_until=NULL WHERE shoot_id=? AND state='pending'",
          shootId,
        ),
      );
      reason = `취소: ${reason} · 과거 담당 ${shoot.director_id ?? '없음'} · 환불 처리 아님`;
      break;
    }
    default:
      throw new DomainError('UNKNOWN_ACTION', '지원하지 않는 동작입니다.');
  }
  return { statements, to, reason };
}
