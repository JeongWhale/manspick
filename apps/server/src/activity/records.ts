// 촬영 변경 이력과 발송 대기 알림을 저장할 SQL을 만듭니다.
import type { Actor } from '@manspick/contracts';
import { statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { id } from '../security/crypto.ts';

/** 트리거와 알림이 사유 문구 대신 판별하는 예약 이벤트 종류입니다. 값은 마이그레이션 0039와 맞춥니다. */
export type BookingEventKind = 'director_schedule_confirmed';

export function timelineStatement(
  env: Env,
  shootId: string,
  actor: Actor,
  from: string | null,
  to: string | null,
  reason: string,
  eventId: string = id(),
  eventKind: BookingEventKind | null = null,
) {
  return statement(
    env,
    'INSERT INTO timeline(id,shoot_id,from_status,to_status,actor_id,actor_name,reason,event_kind) VALUES(?,?,?,?,?,?,?,?)',
    eventId,
    shootId,
    from,
    to,
    actor.id,
    actor.name,
    reason,
    eventKind,
  );
}

export function notification(env: Env, shootId: string, kind: string, body: string) {
  return statement(
    env,
    'INSERT INTO notifications(id,shoot_id,kind,body,send_at) VALUES(?,?,?,?,?)',
    id(),
    shootId,
    kind,
    body,
    new Date().toISOString(),
  );
}
