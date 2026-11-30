// 체험 예약의 배정·확인만 버전과 세션을 같은 SQL에서 확인한 뒤 저장합니다.
import { DomainError } from '@manspick/domain';
import type { Actor, StaffFixtureAssignmentDTO } from '@manspick/contracts';
import { first } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { hash } from './crypto.ts';
import { staffFixtureActor } from './staff-fixtures.ts';

const fields = "'fixture-'||director_username AS directorId, confirmed_at AS confirmedAt, version";

export async function changeFixtureAssignment(
  env: Env,
  actor: Actor,
  token: string,
  bookingId: string,
  confirm: boolean,
  body: Record<string, unknown>,
) {
  if (!(staffFixtureActor in actor) || (confirm && actor.role !== 'director'))
    throw new DomainError('FORBIDDEN', '이 체험 역할로 수행할 수 없는 작업입니다.', 403);
  if (bookingId !== 'demo-page-survey' && bookingId !== 'demo-page-prep')
    throw new DomainError('NOT_FOUND', '체험 예약을 찾을 수 없습니다.', 404);
  const { version, directorId } = body;
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0)
    throw new DomainError('INVALID_INPUT', '목록을 새로고침한 뒤 다시 시도해주세요.');
  if (!confirm && directorId !== null && directorId !== 'fixture-director')
    throw new DomainError('INVALID_INPUT', '체험 디렉터를 선택해주세요.');
  const username = directorId === 'fixture-director' ? 'director' : null;
  const scope = `SELECT b.id FROM staff_fixture_board b WHERE b.id=?
    ${confirm ? "AND b.director_id='fixture-director'" : ''}
    AND EXISTS (SELECT 1 FROM staff_fixture_sessions s JOIN staff_fixture_accounts a ON a.username=s.username
      WHERE s.token_hash=? AND 'fixture-'||a.username=? AND a.role=?
      AND s.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;
  const scopeValues = [bookingId, await hash(token), actor.id, actor.role];
  const changes = confirm
    ? "confirmed_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')"
    : 'director_username=?,confirmed_at=NULL';
  const changed = await first<StaffFixtureAssignmentDTO>(
    env,
    `UPDATE staff_fixture_assignments SET ${changes},version=version+1
      WHERE booking_id IN (${scope}) AND version=?
      AND ${confirm ? 'confirmed_at IS NULL' : 'director_username IS NOT ?'} RETURNING ${fields}`,
    ...(confirm ? [] : [username]),
    ...scopeValues,
    version,
    ...(confirm ? [] : [username]),
  );
  if (changed) return changed;
  const current = await first<StaffFixtureAssignmentDTO>(
    env,
    `SELECT ${fields} FROM staff_fixture_assignments WHERE booking_id IN (${scope})`,
    ...scopeValues,
  );
  if (!current) throw new DomainError('NOT_FOUND', '체험 예약을 찾을 수 없습니다.', 404);
  const alreadyDone = confirm ? current.confirmedAt !== null : current.directorId === directorId;
  if (alreadyDone && (current.version === version || current.version === version + 1))
    return current;
  throw new DomainError('CONFLICT', '배정 상태가 변경되었습니다. 목록을 새로고침해주세요.', 409);
}
