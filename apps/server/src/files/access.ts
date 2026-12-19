// 업로드 파일을 화면용 데이터로 바꾸고 사진별 열람 권한을 확인합니다.
import { CUSTOMER_UPLOAD_KINDS, STAFF_UPLOAD_KINDS } from '@manspick/domain';
import type { Actor, AssetDTO } from '@manspick/contracts';
import type { Env } from '../runtime/env.ts';
import { staffCan } from '../security/permissions.ts';
import { accessibleShoot } from '../shoots/access.ts';

export interface UploadRow {
  id: string;
  shoot_id: string;
  kind: string;
  object_key: string;
  name: string;
  content_type: string;
  size: number;
  visible: number;
  created_at: string;
  uploaded_by: string;
  retry_fingerprint: string | null;
  uploaded_by_name?: string;
}

// actor를 넘기면 그 사용자가 이 파일을 지울 수 있는지도 함께 알려줍니다.
export function assetDTO(upload: UploadRow, actor?: Actor): AssetDTO {
  return {
    id: upload.id,
    shootId: upload.shoot_id,
    kind: upload.kind,
    name: upload.name,
    contentType: upload.content_type,
    size: upload.size,
    visible: Boolean(upload.visible),
    url: `/api/uploads/${upload.id}/blob`,
    createdAt: upload.created_at,
    ...(upload.kind === 'internal_photo' && upload.uploaded_by_name
      ? { uploadedByName: upload.uploaded_by_name }
      : {}),
    ...(actor ? { canDelete: canDeleteUpload(actor, upload) } : {}),
  };
}

// 고객은 본인 촬영에 본인이 올린 설문·의상 사진만, 직원은 직원용 파일만 지웁니다.
// 내부 사진은 올린 직원 본인이나 관리자만 지울 수 있습니다. 촬영 범위는 호출자가 먼저 확인합니다.
export function canDeleteUpload(actor: Actor, upload: UploadRow) {
  if (actor.kind === 'customer')
    return (
      (CUSTOMER_UPLOAD_KINDS as readonly string[]).includes(upload.kind) &&
      upload.uploaded_by === actor.id &&
      upload.shoot_id === (actor.shootId ?? actor.id)
    );
  if (!staffCan(actor, 'direct')) return false;
  if (!(STAFF_UPLOAD_KINDS as readonly string[]).includes(upload.kind)) return false;
  return (
    upload.kind !== 'internal_photo' || upload.uploaded_by === actor.id || actor.role === 'admin'
  );
}

export async function allowedAsset(env: Env, actor: Actor, upload: UploadRow) {
  await accessibleShoot(env, actor, upload.shoot_id);
  return visibleAssets(actor, upload.shoot_id, [upload]).length > 0;
}

// Callers must first authorize the shoot. Asset rules are identical for listings and downloads.
export function visibleAssets(actor: Actor, shootId: string, assets: UploadRow[]) {
  const uploads = assets.filter((upload) => upload.shoot_id === shootId);
  if (staffCan(actor, 'direct')) return uploads;
  if (actor.kind === 'customer')
    return uploads.filter(
      (u) =>
        u.kind === 'survey' || u.kind === 'outfit' || (u.kind === 'plan_ref' && Boolean(u.visible)),
    );
  return [];
}
