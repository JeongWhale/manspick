// API Worker에 연결된 저장소와 로컬 시연 환경인지 확인하는 방법을 정의합니다.

export interface Env {
  DB: Pick<D1Database, 'prepare' | 'batch'>;
  BUCKET: {
    get(key: string): Promise<{ body: ReadableStream<Uint8Array> | ArrayBuffer } | null>;
    put(key: string, bytes: ArrayBuffer, options: R2PutOptions): Promise<unknown>;
    delete(key: string): Promise<void>;
    // 운영 R2에만 있습니다. 기록 없는 객체를 찾는 정기 정리에서만 사용합니다.
    list?(options: { limit: number; cursor?: string }): Promise<{
      objects: { key: string; uploaded: Date }[];
      truncated: boolean;
      cursor?: string;
    }>;
  };
  // 체험 직원 업무와 그 직원이 발급한 개인 링크를 체험 저장소에 연결한 요청에만 설정합니다.
  STAFF_WORKSPACE?: 'demo';
  LOCAL_DEMO?: string;
  BOOKING_TEST_CHECKOUT?: string;
  LUCY_API_KEY?: string;
  LUCY_MID?: string;
  LUCY_NOTI_SECRET?: string;
  LUCY_API_BASE?: string;
  PAY_PROVIDER?: string;
  KOVAN_MID?: string;
  KOVAN_API_KEY?: string;
  KOVAN_PAY_URL?: string;
  KOVAN_PAY_GROUP?: string;
  KOVAN_PAY_TYPE?: string;
  CUSTOMER_FIXTURE_LOGIN?: string;
  STAFF_FIXTURE_LOGIN?: string;
  EMAIL?: {
    send(message: { to: string; from: string; subject: string; text: string }): Promise<unknown>;
  };
  STAFF_EMAIL_FROM?: string;
  STAFF_EMAIL_DOMAIN?: string;
  STAFF_APP_ORIGIN?: string;
  CUSTOMER_APP_ORIGIN?: string;
  KAKAO_ALIMTALK?: { fetch(request: Request): Promise<Response> };
  STAFF_KAKAO?: { fetch(request: Request): Promise<Response> };
  STAFF_KAKAO_START_AT?: string;
  SOLAPI_API_KEY?: string;
  SOLAPI_API_SECRET?: string;
  SOLAPI_PF_ID?: string;
  SOLAPI_STAFF_RECIPIENTS?: string;
  SOLAPI_TEMPLATE_ASSIGNMENT?: string;
  SOLAPI_TEMPLATE_SCHEDULE_CONFIRMED?: string;
  SOLAPI_TEMPLATE_BOOKING_RECEIVED?: string;
  // 소셜 가입 고객의 휴대전화 확인용 인증번호 알림톡 템플릿입니다. 변수는 #{인증번호}입니다.
  SOLAPI_TEMPLATE_SIGNUP_CODE?: string;
  BOOKING_LINK_ENCRYPTION_KEY?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  KAKAO_CLIENT_ID?: string;
  KAKAO_CLIENT_SECRET?: string;
  NAVER_CLIENT_ID?: string;
  NAVER_CLIENT_SECRET?: string;
  // 비공개 테스트 Worker가 관리자 앱의 요청에만 설정합니다.
  ADMIN_TEST?: boolean;
  // 비공개 테스트 Worker가 고객 앱의 신규 예약 연결에만 설정합니다.
  CUSTOMER_TEST?: boolean;
}

export function appOrigin(value: string | undefined, allowLocal = false) {
  try {
    const url = new URL(value ?? '');
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    if (url.protocol === 'https:') return url.origin;
    if (
      allowLocal &&
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    )
      return url.origin;
  } catch {
    return null;
  }
  return null;
}

export function localDemo(request: Request, env: Env) {
  return (
    env.LOCAL_DEMO === 'true' &&
    ['localhost', '127.0.0.1', '[::1]'].includes(new URL(request.url).hostname)
  );
}

export function isAdminTestRequest(request: Request, env: Env) {
  return (
    env.ADMIN_TEST === true &&
    request.headers.get('X-Manspick-Surface') === 'admin' &&
    new URL(request.url).protocol === 'https:'
  );
}

function isSecureCustomerRequest(request: Request) {
  return (
    request.headers.get('X-Manspick-Surface') === 'user' &&
    new URL(request.url).protocol === 'https:'
  );
}

export function isCustomerTestRequest(request: Request, env: Env) {
  return env.CUSTOMER_TEST === true && isSecureCustomerRequest(request);
}

export function isProductionCustomerFixtureRequest(request: Request, env: Env) {
  const origin = new URL(request.url).origin;
  return (
    env.CUSTOMER_FIXTURE_LOGIN === 'true' &&
    isSecureCustomerRequest(request) &&
    origin === appOrigin(env.CUSTOMER_APP_ORIGIN) &&
    request.headers.get('Origin') === origin &&
    request.headers.get('X-Manspick-Customer-Fixture') === '1'
  );
}

export function testCheckoutEnabled(request: Request, env: Env) {
  return (
    localDemo(request, env) ||
    ((env.CUSTOMER_TEST === true || env.BOOKING_TEST_CHECKOUT === 'true') &&
      isSecureCustomerRequest(request))
  );
}
