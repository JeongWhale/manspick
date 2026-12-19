// 직원의 배정과 고객 본인 여부에 맞춰 조회 가능한 촬영을 찾습니다.
import { DomainError, STATUSES, staffStageOf } from '@manspick/domain';
import type { ShootStatus } from '@manspick/domain';
import type { Actor } from '@manspick/contracts';
import { first } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { operationAllowed } from '../security/permissions.ts';
import { customerFixtureSession } from '../security/customer-fixture.ts';

export interface ShootRow {
  id: string;
  customer_id: string;
  booking_customer_id: string;
  customer_name: string;
  phone: string;
  status: ShootStatus;
  package_id: string;
  package_snapshot: string;
  addons_json: string;
  total_amount: number;
  director_id: string | null;
  director_name: string | null;
  starts_at: string | null;
  ends_at: string | null;
  survey_due_at: string | null;
  outfit_due_at: string | null;
  version: number;
  token_version: number;
  payment_state: string;
  pending_notifications: number;
  created_at: string;
}

// 가상 예약의 여정과 설문만 열고 결제 원장에는 실제 수납을 기록하지 않습니다.
export function customerJourneyPaymentState(actor: Actor, shoot: ShootRow) {
  return actor.kind === 'customer' && actor.shootId === shoot.id && customerFixtureSession in actor
    ? 'confirmed'
    : shoot.payment_state;
}

// 같은 번호로 다시 접수해도 이번 예약에서 작성한 이름만 표시합니다.
export const bookingCustomerName = `COALESCE((SELECT json_extract(w.profile_json,'$.bookingName')
  FROM shoot_workspace w WHERE w.shoot_id=s.id AND json_valid(w.profile_json)),c.name)`;

// 로그인한 회원과 예약 연락처가 다르면 주문에 연결된 회원의 상세 주소를 사용합니다.
export const bookingCustomerId = 'COALESCE(o.customer_id,s.customer_id)';

// 후보제 예약은 확정한 후보 시각을, 이전 고정 일정 예약은 촬영에 저장된 시각을 사용합니다.
export const scheduledStart = `COALESCE(
  (SELECT t.starts_at FROM booking_confirmations c JOIN booking_time_options t ON t.id=c.option_id
   WHERE c.booking_id=s.id),
  CASE WHEN NOT EXISTS(SELECT 1 FROM booking_time_options t WHERE t.booking_id=s.id)
       THEN s.starts_at END
)`;

export const basePaymentState =
  "COALESCE((SELECT state FROM payments WHERE shoot_id=s.id AND kind='base' LIMIT 1),'pending')";

// 보드와 개별 주문은 같은 수납·확정 일정·촬영 상태로 단계를 계산합니다.
export function boardStageSql(todaySql = '?') {
  // 촬영 완료 이후 단계는 날짜와 관계없이 상태의 단계 매핑을 따릅니다.
  const milestones = STATUSES.filter(({ stage }) => stage >= staffStageOf('complete'))
    .map(({ id, stage }) => `WHEN status='${id}' THEN ${stage}`)
    .join(' ');
  return `CASE WHEN status='cancelled' THEN NULL
  ${milestones}
  WHEN payment_state!='confirmed' THEN NULL
  WHEN scheduled_at IS NULL THEN ${staffStageOf('scheduling')}
  ELSE (SELECT CASE WHEN shoot_day < today THEN ${staffStageOf('complete')} WHEN shoot_day = today THEN ${staffStageOf('shoot')} ELSE ${staffStageOf('details')} END
        FROM (SELECT date(scheduled_at,'+09:00') AS shoot_day, ${todaySql} AS today))
  END`;
}

export const SHOOT_SELECT = `SELECT s.*,${bookingCustomerId} AS booking_customer_id,${bookingCustomerName} AS customer_name,c.phone,d.name AS director_name,
${basePaymentState} AS payment_state,
(SELECT COUNT(*) FROM notifications WHERE shoot_id=s.id AND state='local_pending') AS pending_notifications,
(SELECT json_group_array(json_object('id',addon_id,'name',name)) FROM
  (SELECT addon_id,name FROM shoot_addons WHERE shoot_id=s.id ORDER BY addon_id)) AS addons_json
FROM shoots s JOIN customers c ON c.id=s.customer_id LEFT JOIN staff d ON d.id=s.director_id
LEFT JOIN bookings b ON b.id=s.id LEFT JOIN orders o ON o.id=b.order_id`;

export function scope(actor: Actor, mine = false) {
  // 예약 세션은 그 촬영만 보고, 예약 없이 로그인한 회원 계정은 어떤 촬영도 볼 수 없습니다.
  if (actor.kind === 'customer') {
    const shootId = actor.shootId ?? (actor.customerId ? undefined : actor.id);
    return shootId ? { sql: 's.id=?', values: [shootId] } : { sql: '0=1', values: [] };
  }
  if (operationAllowed(actor))
    return mine ? { sql: 's.director_id=?', values: [actor.id] } : { sql: '1=1', values: [] };
  return { sql: '0=1', values: [] };
}

export async function accessibleShoot(env: Env, actor: Actor, shootId: string) {
  const access = scope(actor);
  const shoot = await first<ShootRow>(
    env,
    `${SHOOT_SELECT} WHERE s.id=? AND ${access.sql}`,
    shootId,
    ...access.values,
  );
  if (!shoot) throw new DomainError('NOT_FOUND', '촬영을 찾을 수 없습니다.', 404);
  return shoot;
}
