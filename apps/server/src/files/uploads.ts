// 이미지 업로드·삭제·다운로드를 처리하고 저장 실패 시 남은 파일을 정리합니다.
import {
  CUSTOMER_UPLOAD_KINDS,
  DomainError,
  STAFF_UPLOAD_KINDS,
  UPLOAD_MAX_BYTES,
  UPLOAD_RATE_LIMITS,
  uploadLimit,
} from '@manspick/domain';
import type { Actor } from '@manspick/contracts';
import { batch, first, statement } from '../database/statements.ts';
import type { SqlValue } from '../database/statements.ts';
import { isAdminTestRequest, localDemo } from '../runtime/env.ts';
import type { Env } from '../runtime/env.ts';
import { hash, id } from '../security/crypto.ts';
import { sessionRateKey } from '../security/sessions.ts';
import { accessibleShoot } from '../shoots/access.ts';
import { allowedAsset, assetDTO, canDeleteUpload } from './access.ts';
import type { UploadRow } from './access.ts';
import { timelineStatement } from '../activity/records.ts';

const MAX_FILE = UPLOAD_MAX_BYTES;
const kindLabels: Record<string, string> = {
  survey: '본인',
  outfit: '의상',
  plan_ref: '기획 참고',
  internal_photo: '내부',
};

export function imageType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (
    bytes.length >= 24 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => bytes[i] === value)
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const width = view.getUint32(16);
    const height = view.getUint32(20);
    if (width < 1 || height < 1 || width * height > 60000000)
      throw new DomainError('IMAGE_DIMENSIONS', '이미지 해상도를 줄여주세요.');
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF' &&
    new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP'
  )
    return 'image/webp';
  throw new DomainError('INVALID_FILE', 'JPEG·PNG·WebP 이미지 파일만 업로드할 수 있습니다.');
}

async function limitedFormData(request: Request) {
  if (!request.headers.get('Content-Type')?.startsWith('multipart/form-data'))
    throw new DomainError('MULTIPART_REQUIRED', '파일 업로드 형식을 확인해주세요.');
  if (!request.body) throw new DomainError('FILE_REQUIRED', '파일을 선택해주세요.');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const next = await reader.read();
      if (next.done) break;
      total += next.value.length;
      if (total > MAX_FILE + 512 * 1024) {
        void reader.cancel().catch(() => {});
        throw new DomainError('FILE_TOO_LARGE', '이미지는 한 장당 10MB 이하로 올려주세요.', 413);
      }
      chunks.push(next.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    return await new Response(bytes.buffer, {
      headers: { 'Content-Type': request.headers.get('Content-Type') ?? '' },
    }).formData();
  } catch {
    throw new DomainError('INVALID_MULTIPART', '업로드 내용을 확인해주세요.');
  }
}

// 세션마다 정해진 시간 안의 업로드 요청 수를 세고 넘으면 거부합니다.
async function enforceUploadRate(request: Request, env: Env, actor: Actor) {
  const rule = UPLOAD_RATE_LIMITS[actor.kind];
  const key = `upload:${await sessionRateKey(request, actor)}`;
  const now = new Date();
  await statement(
    env,
    'INSERT INTO rate_limits(key,count,resets_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN resets_at<? THEN 1 ELSE count+1 END,resets_at=CASE WHEN resets_at<? THEN excluded.resets_at ELSE resets_at END',
    key,
    new Date(now.getTime() + rule.windowMinutes * 60000).toISOString(),
    now.toISOString(),
    now.toISOString(),
  ).run();
  const rate = await first<{ count: number }>(
    env,
    'SELECT count FROM rate_limits WHERE key=?',
    key,
  );
  if (rate && rate.count > rule.count)
    throw new DomainError(
      'UPLOAD_RATE_LIMITED',
      `사진은 ${rule.windowMinutes}분에 ${rule.count}장까지 올릴 수 있습니다. 잠시 후 다시 시도해주세요.`,
      429,
    );
}

function uploadLimitError(kind: string) {
  return new DomainError(
    'UPLOAD_LIMIT',
    `${kindLabels[kind] ?? ''} 사진은 촬영당 ${uploadLimit(kind)}장까지 올릴 수 있습니다. 기존 사진을 지운 뒤 올려주세요.`,
    409,
  );
}

async function uploadCount(env: Env, shootId: string, kind: string) {
  const row = await first<{ n: number }>(
    env,
    'SELECT COUNT(*) AS n FROM uploads WHERE shoot_id=? AND kind=?',
    shootId,
    kind,
  );
  return row?.n ?? 0;
}

// 촬영 버전을 올리지 않고 조건만 확인해 저장합니다. 업로드가 설문 자동 저장이나
// 다른 사진 업로드와 버전 충돌(409)을 일으키지 않게 합니다.
async function guardedBatch(
  env: Env,
  condition: { sql: string; values: SqlValue[] },
  statements: D1PreparedStatement[],
) {
  const guard = id();
  return batch(env, [
    statement(
      env,
      `INSERT INTO mutation_guards(id,ok) SELECT ?,CASE WHEN ${condition.sql} THEN 1 ELSE 0 END`,
      guard,
      ...condition.values,
    ),
    ...statements,
    statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard),
  ]);
}

export async function upload(request: Request, env: Env, actor: Actor) {
  await enforceUploadRate(request, env, actor);
  const form = await limitedFormData(request);
  const shootId = form.get('shootId');
  const kind = form.get('kind');
  const file = form.get('file');
  if (typeof shootId !== 'string' || typeof kind !== 'string' || !(file instanceof File))
    throw new DomainError('INVALID_UPLOAD', '촬영·파일 종류·파일이 필요합니다.');
  const shoot = await accessibleShoot(env, actor, shootId);
  if (shoot.status === 'cancelled')
    throw new DomainError('CANCELLED', '취소된 촬영에는 올릴 수 없습니다.', 409);
  const allowed: readonly string[] =
    actor.kind === 'customer' ? CUSTOMER_UPLOAD_KINDS : STAFF_UPLOAD_KINDS;
  if (!allowed.includes(kind))
    throw new DomainError('FORBIDDEN', '이 종류의 파일을 올릴 권한이 없습니다.', 403);
  const retryKey = request.headers.get('Idempotency-Key');
  if (retryKey && !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(retryKey))
    throw new DomainError('INVALID_UPLOAD_KEY', '업로드 식별자를 확인해주세요.');
  const uploadId = retryKey
    ? await hash(JSON.stringify([actor.kind, actor.id, shootId, retryKey]))
    : id();
  if (file.size < 1 || file.size > MAX_FILE)
    throw new DomainError('FILE_TOO_LARGE', '이미지는 한 장당 10MB 이하로 올려주세요.', 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const contentType = imageType(bytes);
  if (file.type !== contentType)
    throw new DomainError('FILE_TYPE_MISMATCH', '실제 파일 형식과 표시 형식이 일치하지 않습니다.');
  const fingerprint = retryKey
    ? await hash(JSON.stringify([kind, file.name, await hash(bytes.buffer)]))
    : null;
  const previous = retryKey
    ? await first<UploadRow>(env, 'SELECT * FROM uploads WHERE id=?', uploadId)
    : null;
  if (previous) return retryResult(previous, fingerprint);
  const limit = uploadLimit(kind);
  if ((await uploadCount(env, shootId, kind)) >= limit) throw uploadLimitError(kind);
  // Concurrent retries must never overwrite or delete each other's object.
  const key = `${shootId}/${kind}/${id()}`;
  const name = file.name.replace(/[\/\\\x00-\x1f]/g, '_').slice(0, 120);
  await env.BUCKET.put(key, bytes.buffer, { httpMetadata: { contentType } });
  const statements = [
    statement(
      env,
      'INSERT INTO uploads(id,shoot_id,kind,object_key,name,content_type,size,uploaded_by,retry_fingerprint) VALUES(?,?,?,?,?,?,?,?,?)',
      uploadId,
      shootId,
      kind,
      key,
      name,
      contentType,
      file.size,
      actor.id,
      fingerprint,
    ),
  ];
  statements.push(
    timelineStatement(env, shootId, actor, shoot.status, shoot.status, `${kind} 파일 업로드`),
  );
  try {
    // 동시에 올린 사진이 상한을 함께 넘지 않도록 개수도 저장과 같은 배치에서 다시 확인합니다.
    await guardedBatch(
      env,
      {
        sql: "EXISTS(SELECT 1 FROM shoots WHERE id=? AND status!='cancelled') AND (SELECT COUNT(*) FROM uploads WHERE shoot_id=? AND kind=?)<?",
        values: [shootId, shootId, kind, limit],
      },
      statements,
    );
  } catch (error) {
    const existing = await first<UploadRow>(env, 'SELECT * FROM uploads WHERE id=?', uploadId);
    if (existing?.object_key !== key) await env.BUCKET.delete(key);
    if (existing && retryKey) return retryResult(existing, fingerprint);
    if (!existing && (await uploadCount(env, shootId, kind)) >= limit) throw uploadLimitError(kind);
    throw error;
  }
  const result = await first<UploadRow>(env, 'SELECT * FROM uploads WHERE id=?', uploadId);
  if (!result) throw new DomainError('UPLOAD_FAILED', '업로드 기록을 확인할 수 없습니다.', 500);
  return assetDTO(result, actor);
}

// 파일 기록을 먼저 지우고 R2 본문을 지웁니다. 본문 삭제가 실패해도 기록이 없는 객체는
// 정기 정리 작업(storage-sweep.ts)이 찾아 지웁니다.
export async function deleteUpload(env: Env, actor: Actor, uploadId: string) {
  const upload = await first<UploadRow>(env, 'SELECT * FROM uploads WHERE id=?', uploadId);
  if (!upload || !(await allowedAsset(env, actor, upload)))
    throw new DomainError('NOT_FOUND', '파일을 찾을 수 없습니다.', 404);
  if (!canDeleteUpload(actor, upload))
    throw new DomainError('FORBIDDEN', '이 파일을 지울 권한이 없습니다.', 403);
  const shoot = await accessibleShoot(env, actor, upload.shoot_id);
  if (shoot.status === 'cancelled')
    throw new DomainError('CANCELLED', '취소된 촬영의 파일은 지울 수 없습니다.', 409);
  if (await first(env, 'SELECT 1 FROM requests WHERE upload_id=? LIMIT 1', uploadId))
    throw new DomainError('UPLOAD_IN_USE', '요청에 첨부된 파일은 지울 수 없습니다.', 409);
  // 제출한 설문에는 본인 사진이 1장 이상 남아 있어야 합니다.
  const keepFacePhoto =
    "(NOT EXISTS(SELECT 1 FROM booking_surveys WHERE booking_id=? AND submitted_at IS NOT NULL) OR (SELECT COUNT(*) FROM uploads WHERE shoot_id=? AND kind='survey')>1)";
  const lastFacePhoto =
    upload.kind === 'survey' &&
    !(await first(env, `SELECT 1 AS ok WHERE ${keepFacePhoto}`, upload.shoot_id, upload.shoot_id));
  if (lastFacePhoto)
    throw new DomainError(
      'FACE_PHOTO_REQUIRED',
      '제출한 설문에는 본인 사진이 1장 이상 필요합니다. 새 사진을 먼저 올린 뒤 지워주세요.',
      409,
    );
  await guardedBatch(
    env,
    {
      sql: `EXISTS(SELECT 1 FROM shoots WHERE id=? AND status!='cancelled') AND EXISTS(SELECT 1 FROM uploads WHERE id=? AND object_key=?) AND NOT EXISTS(SELECT 1 FROM requests WHERE upload_id=?)${upload.kind === 'survey' ? ` AND ${keepFacePhoto}` : ''}`,
      values: [
        upload.shoot_id,
        upload.id,
        upload.object_key,
        upload.id,
        ...(upload.kind === 'survey' ? [upload.shoot_id, upload.shoot_id] : []),
      ],
    },
    [
      statement(env, 'DELETE FROM booking_photos WHERE id=?', upload.id),
      statement(env, 'DELETE FROM uploads WHERE id=?', upload.id),
      timelineStatement(
        env,
        upload.shoot_id,
        actor,
        shoot.status,
        shoot.status,
        `${upload.kind} 파일 삭제`,
      ),
    ],
  );
  try {
    await env.BUCKET.delete(upload.object_key);
  } catch (error) {
    console.warn('upload object delete failed; storage sweep will retry', error);
  }
  return { id: upload.id, deleted: true as const };
}

function retryResult(existing: UploadRow, fingerprint: string | null) {
  if (!fingerprint || existing.retry_fingerprint !== fingerprint)
    throw new DomainError('UPLOAD_KEY_REUSED', '다른 파일은 새로 업로드해주세요.', 409);
  return assetDTO(existing);
}

function demoSvg(index: number) {
  const colors = [
    ['#1e3a5f', '#6d8a9a'],
    ['#4c4138', '#b9a48d'],
    ['#354a3d', '#8eaa97'],
    ['#43394e', '#a397b0'],
  ];
  const [dark, light] = colors[index % colors.length] ?? colors[0]!;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800"><rect width="600" height="800" fill="${dark}"/><rect x="40" y="40" width="520" height="720" rx="6" fill="${light}" opacity=".2"/><circle cx="300" cy="275" r="90" fill="${light}"/><path d="M135 690c0-190 65-280 165-280s165 90 165 280" fill="${light}"/><text x="300" y="745" font-family="sans-serif" font-size="20" fill="#fff" text-anchor="middle">LOCAL DEMO · ${String(index + 1).padStart(2, '0')}</text></svg>`;
}

export async function download(request: Request, env: Env, actor: Actor, uploadId: string) {
  const upload = await first<UploadRow>(env, 'SELECT * FROM uploads WHERE id=?', uploadId);
  if (!upload || !(await allowedAsset(env, actor, upload)))
    throw new DomainError('NOT_FOUND', '파일을 찾을 수 없습니다.', 404);
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline; filename="manspick-image"',
  });
  const object = await env.BUCKET.get(upload.object_key);
  if (object) {
    headers.set('Content-Type', upload.content_type);
    return new Response(object.body, { headers });
  }
  if (
    upload.object_key.startsWith('demo/') &&
    (env.STAFF_WORKSPACE === 'demo' ||
      localDemo(request, env) ||
      (actor.kind === 'staff' && isAdminTestRequest(request, env)))
  ) {
    const index = Number(upload.id.match(/\d+$/)?.[0] ?? 0);
    const body = demoSvg(index);
    headers.set('Content-Type', 'image/svg+xml');
    return new Response(body, { headers });
  }
  throw new DomainError('FILE_MISSING', '저장된 파일이 없습니다. 운영자에게 확인해주세요.', 404);
}
