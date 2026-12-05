// 촬영 업무를 저장하는 트랜잭션에 현재 담당자의 내 알림을 함께 추가합니다.
import type { StaffInboxItemDTO } from '@manspick/contracts';
import { statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';

export function staffInboxEvent(
  env: Env,
  bookingId: string,
  kind: Exclude<StaffInboxItemDTO['kind'], 'assignment' | 'schedule_confirmed'>,
  body: string,
) {
  return statement(
    env,
    `INSERT INTO staff_notifications(id,booking_id,staff_id,kind,body)
     SELECT lower(hex(randomblob(16))),s.id,p.id,?,? FROM shoots s
     JOIN staff p ON (p.id=s.director_id AND p.role='director')
       OR (?='staff_schedule_updated' AND p.role IN ('admin','staff') AND EXISTS(
         SELECT 1 FROM booking_staff a WHERE a.booking_id=s.id AND a.staff_id=p.id
           AND a.role='cs' AND a.released_at IS NULL))
     WHERE s.id=? AND p.active=1`,
    kind,
    body,
    kind,
    bookingId,
  );
}
