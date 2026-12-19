// 랜딩에서 고객 앱(로그인·내 촬영) 화면으로 가는 주소를 만듭니다.
// 두 앱을 같은 도메인으로 묶으면 NEXT_PUBLIC_CUSTOMER_APP_ORIGIN을 빈 값으로 두어 /user 경로를 그대로 씁니다.
const configured = process.env.NEXT_PUBLIC_CUSTOMER_APP_ORIGIN;
const customerOrigin = (
  configured !== undefined
    ? configured
    : process.env.NODE_ENV === 'development'
      ? 'http://localhost:3001'
      : 'https://manspick-user.manspick.workers.dev'
)
  .trim()
  .replace(/\/+$/, '');

export function customerAppUrl(path: `/user/${string}`) {
  return customerOrigin + path;
}

/** 로그인 뒤 돌아올 랜딩 경로(next)를 붙인 고객 로그인 주소입니다. */
export function customerLoginUrl(next?: string) {
  return customerAppUrl(
    `/user/login${next ? `?next=${encodeURIComponent(next)}` : ''}` as `/user/${string}`,
  );
}
