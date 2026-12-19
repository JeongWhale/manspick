// 촬영 사진 업로드의 종류별 개수 상한과 세션당 업로드 빈도 제한을 정합니다.

export const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;

export const CUSTOMER_UPLOAD_KINDS = ['survey', 'outfit'] as const;
export const STAFF_UPLOAD_KINDS = ['plan_ref', 'internal_photo'] as const;
export type UploadKind =
  (typeof CUSTOMER_UPLOAD_KINDS)[number] | (typeof STAFF_UPLOAD_KINDS)[number];

// 한 촬영에 종류별로 남겨둘 수 있는 최대 장수입니다. 지운 사진은 세지 않습니다.
export const UPLOAD_LIMITS: Record<UploadKind, number> = {
  survey: 10,
  outfit: 20,
  plan_ref: 20,
  internal_photo: 300,
};

// 같은 로그인 세션이 정해진 시간 안에 보낼 수 있는 업로드 요청 수입니다. 재시도도 셉니다.
export const UPLOAD_RATE_LIMITS = {
  customer: { count: 30, windowMinutes: 10 },
  staff: { count: 200, windowMinutes: 10 },
} as const;

export function uploadLimit(kind: string) {
  return Object.hasOwn(UPLOAD_LIMITS, kind) ? UPLOAD_LIMITS[kind as UploadKind] : 0;
}

export function uploadLimitText(kind: string) {
  return `최대 ${uploadLimit(kind)}장 · 장당 ${UPLOAD_MAX_BYTES / 1024 / 1024}MB까지`;
}
