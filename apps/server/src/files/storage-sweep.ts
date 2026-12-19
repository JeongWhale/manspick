// 업로드 기록(D1) 없이 R2에 남은 사진 객체를 정기 작업에서 조금씩 찾아 지웁니다.
import { CUSTOMER_UPLOAD_KINDS, STAFF_UPLOAD_KINDS } from '@manspick/domain';
import { first, rows, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';

// 한 번의 정기 작업에서 살펴보는 R2 객체 수의 상한입니다.
export const ORPHAN_SWEEP_LIMIT = 100;
// 업로드는 R2에 먼저 저장한 뒤 D1에 기록합니다. 진행 중인 업로드를 지우지 않도록 이 시간 이상 지난 객체만 봅니다.
export const ORPHAN_GRACE_MS = 60 * 60 * 1000;
const SWEEP = 'uploads';
const kinds = [...CUSTOMER_UPLOAD_KINDS, ...STAFF_UPLOAD_KINDS].join('|');
// uploads.ts가 만드는 `촬영ID/종류/UUID` 형식의 키만 정리 대상으로 봅니다.
const uploadKey = new RegExp(
  `^[^/]+/(?:${kinds})/[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}$`,
  'i',
);

export async function sweepOrphanUploads(env: Env, now = new Date(), limit = ORPHAN_SWEEP_LIMIT) {
  // 직원 체험 저장소는 파일을 D1에 두므로 운영 R2 목록이 있을 때만 실행합니다.
  if (!env.BUCKET.list || env.STAFF_WORKSPACE) return { scanned: 0, deleted: [] as string[] };
  const state = await first<{ cursor: string | null }>(
    env,
    'SELECT cursor FROM storage_sweeps WHERE name=?',
    SWEEP,
  );
  const page = await env.BUCKET.list({
    limit: Math.max(1, Math.min(limit, ORPHAN_SWEEP_LIMIT)),
    ...(state?.cursor ? { cursor: state.cursor } : {}),
  });
  const candidates = page.objects
    .filter(
      (object) =>
        uploadKey.test(object.key) && now.getTime() - object.uploaded.getTime() > ORPHAN_GRACE_MS,
    )
    .map((object) => object.key);
  const known = new Set(
    candidates.length
      ? (
          await rows<{ object_key: string }>(
            env,
            'SELECT object_key FROM uploads WHERE object_key IN (SELECT value FROM json_each(?))',
            JSON.stringify(candidates),
          )
        ).map((row) => row.object_key)
      : [],
  );
  const deleted = candidates.filter((key) => !known.has(key));
  for (const key of deleted) await env.BUCKET.delete(key);
  // 목록 끝에 닿으면 다음 작업은 처음부터 다시 봅니다.
  await statement(
    env,
    'INSERT INTO storage_sweeps(name,cursor,updated_at) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET cursor=excluded.cursor,updated_at=excluded.updated_at',
    SWEEP,
    page.truncated ? (page.cursor ?? null) : null,
    now.toISOString(),
  ).run();
  return { scanned: page.objects.length, deleted };
}
