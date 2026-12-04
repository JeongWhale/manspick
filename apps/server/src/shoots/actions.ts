// 촬영 접근 권한을 확인하고 명령의 변경 내용을 버전 검사와 함께 한 번만 저장합니다.
import { DomainError } from '@manspick/domain';
import type { Actor } from '@manspick/contracts';
import { timelineStatement } from '../activity/records.ts';
import { mutate } from '../database/mutations.ts';
import { first, statement } from '../database/statements.ts';
import { requiredText } from '../http/input.ts';
import type { Env } from '../runtime/env.ts';
import { accessibleShoot } from './access.ts';
import { shootDetail } from './queries.ts';
import { prepareBoardAdvance, prepareLifecycle } from './commands/lifecycle.ts';
import { preparePayment } from './commands/payments.ts';
import { preparePreparation } from './commands/preparation.ts';
import { prepareFollowUp } from './commands/follow-up.ts';
import type { PreparedCommand } from './commands/types.ts';
import { prepareWorkspace } from './commands/workspace.ts';
import { prepareAssignment } from './assignment.ts';
import { prepareStaffSchedule } from './staff-schedule.ts';
import { prepareScheduleConfirmation } from './commands/schedule-confirmation.ts';
import { prepareOperations } from './commands/operations.ts';
import { scheduledWork } from './scheduled-work.ts';

export async function act(
  env: Env,
  actor: Actor,
  shootId: string,
  body: Record<string, unknown>,
  includeAssignmentCandidates = true,
) {
  await writeShootAction(env, actor, shootId, body);
  return shootDetail(env, actor, shootId, includeAssignmentCandidates);
}

export async function writeShootAction(
  env: Env,
  actor: Actor,
  shootId: string,
  body: Record<string, unknown>,
  eventId?: string,
) {
  const shoot = await accessibleShoot(env, actor, shootId);
  if (shoot.status === 'cancelled')
    throw new DomainError('CANCELLED', '취소된 촬영은 변경할 수 없습니다.', 409);
  const type = requiredText(body, 'type', 40);
  const now = new Date().toISOString();
  const context = { env, actor, shoot, shootId, body, now, noteId: eventId };
  let prepared: PreparedCommand | null;
  switch (type) {
    case 'add_task':
    case 'complete_task':
    case 'enter_campaign':
      prepared = await prepareOperations(type, context);
      break;
    case 'set_staff_schedule':
      prepared = await prepareStaffSchedule(context);
      break;
    case 'confirm_schedule':
      prepared = await prepareScheduleConfirmation(context);
      break;
    case 'advance_board_stage':
      prepared = await prepareBoardAdvance(context);
      break;
    case 'change_status':
    case 'note':
    case 'cancel':
    case 'release_hold':
      prepared = await prepareLifecycle(type, context);
      break;
    case 'confirm_payment':
    case 'request_deposit':
      prepared = await preparePayment(type, context);
      break;
    case 'save_survey':
    case 'share_plan':
      prepared = await preparePreparation(type, context);
      break;
    case 'resolve_request':
      prepared = await prepareFollowUp(type, context);
      break;
    case 'save_preparation':
    case 'mark_preparation_read':
    case 'confirm_preparation':
    case 'save_field_checklist':
    case 'complete_field':
      prepared = await prepareWorkspace(type, context);
      break;
    case 'assign_staff':
      prepared = await prepareAssignment(context);
      break;
    default:
      throw new DomainError('UNKNOWN_ACTION', '지원하지 않는 동작입니다.');
  }
  if (!prepared) return;
  if (
    !shoot.starts_at &&
    scheduledWork.includes(type) &&
    (await first(env, 'SELECT 1 FROM booking_time_options WHERE booking_id=? LIMIT 1', shootId))
  )
    throw new DomainError(
      'CONFIRM_SCHEDULE_FIRST',
      '담당 디렉터가 촬영 일정을 확정한 후 진행해주세요.',
      409,
    );
  const { statements, to, reason, condition } = prepared;
  statements.push(statement(env, 'UPDATE shoots SET status=? WHERE id=?', to, shootId));
  statements.push(timelineStatement(env, shootId, actor, shoot.status, to, reason, eventId));
  await mutate(env, shoot, statements, condition);
}
