// 예약·지표 회귀 테스트에 로컬 시연 환경과 메모리 DB, 디렉터 확정 절차를 제공합니다.
import type { DatabaseSync } from 'node:sqlite';
import type { Actor } from '@manspick/contracts';
import { confirmBooking } from '../../apps/server/src/shoots/booking-resources.ts';
import type { Env } from '../../apps/server/src/runtime/env.ts';
import { LocalD1 } from './local-d1.ts';

export function setup() {
  const d1 = new LocalD1();
  const env: Env = {
    LOCAL_DEMO: 'true',
    DB: d1 as unknown as D1Database,
    BUCKET: {} as R2Bucket,
  };
  return { db: d1.database, env };
}

export function bookedShootId(db: DatabaseSync, phone: string) {
  const shoot = db
    .prepare(
      "SELECT s.id FROM shoots s JOIN customers c ON c.id=s.customer_id WHERE c.phone=? AND s.status!='cancelled'",
    )
    .get(phone);
  if (!shoot) throw new Error('Expected an active booking in the test database');
  return String(shoot.id);
}

// 접수된 희망 일시 중 가장 이른 후보를 배정 디렉터의 확정 명령으로 점유합니다.
export async function confirmEarliestOption(
  env: Env,
  db: DatabaseSync,
  shootId: string,
  location = '테스트 미팅 장소',
) {
  const shoot = db.prepare('SELECT director_id FROM shoots WHERE id=?').get(shootId);
  const option = db
    .prepare('SELECT id FROM booking_time_options WHERE booking_id=? ORDER BY starts_at LIMIT 1')
    .get(shootId);
  if (!shoot?.director_id || !option) throw new Error('Expected an assigned booking option');
  // 확정 명령은 고객 설문 제출 이후에만 열리므로 제출 시각을 먼저 기록합니다.
  db.prepare('UPDATE surveys SET submitted_at=COALESCE(submitted_at,?) WHERE shoot_id=?').run(
    new Date().toISOString(),
    shootId,
  );
  const director: Actor = {
    kind: 'staff',
    role: 'director',
    id: String(shoot.director_id),
    name: '담당 디렉터',
  };
  return confirmBooking(env, director, shootId, { optionId: String(option.id), location });
}
