// 로그인 화면에 붙은 next(다음 화면)를 검사해 보관하고, 로그인·가입이 끝나면 그 주소로 보냅니다.
import { customerPath } from './routes';

const nextKey = 'manspick-login-next';
const landingOrigin =
  process.env.NEXT_PUBLIC_LANDING_APP_ORIGIN?.trim().replace(/\/+$/, '') ||
  (process.env.NODE_ENV === 'development' ? 'http://localhost:3000' : 'https://www.manspick.co.kr');

/** 같은 사이트 안의 경로만 받습니다. "//"·"/\\"로 시작하는 외부 주소와 제어 문자는 버립니다. */
export function safeNext(value: string | null | undefined) {
  if (!value || value.length > 1000) return null;
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  return value;
}

/** /user/… 는 고객 앱 안에서, 그 밖의 경로(결제 등)는 랜딩 사이트에서 엽니다. */
export function nextUrl(next: string) {
  return next.startsWith('/user/') ? next : landingOrigin + next;
}

export function rememberNext(next: string | null) {
  try {
    if (next) sessionStorage.setItem(nextKey, next);
    else sessionStorage.removeItem(nextKey);
  } catch {
    // 저장하지 못하면 로그인 뒤 고객 홈으로 갑니다.
  }
}

export function storedNext() {
  try {
    return safeNext(sessionStorage.getItem(nextKey));
  } catch {
    return null;
  }
}

/** 로그인·가입이 끝난 뒤 갈 주소입니다. 보관한 next는 한 번 쓰고 지웁니다. */
export function afterLoginUrl() {
  const next = storedNext();
  rememberNext(null);
  return next ? nextUrl(next) : customerPath(undefined, 'home');
}
