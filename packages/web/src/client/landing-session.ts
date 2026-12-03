// 같은 출처의 탭에서 마지막 실제 활동 후 30분간 익명 세션과 최초 기기를 공유합니다.
export const landingSessionTimeoutMs = 30 * 60 * 1000;
const key = 'mp-landing-session';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type LandingSession = {
  sessionId: string;
  device: 'mobile' | 'desktop';
  lastActivity: number;
};

let fallback: LandingSession | undefined;

function storedSession(): LandingSession | undefined {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (
      value &&
      typeof value.sessionId === 'string' &&
      uuid.test(value.sessionId) &&
      (value.device === 'mobile' || value.device === 'desktop') &&
      Number.isSafeInteger(value.lastActivity)
    )
      return value;
  } catch {
    // 저장소 사용이 제한된 브라우저에서도 현재 페이지의 방문은 이어집니다.
  }
  return fallback;
}

function touch(session: LandingSession, now: number): LandingSession {
  fallback = { ...session, lastActivity: now };
  try {
    localStorage.setItem(key, JSON.stringify(fallback));
  } catch {
    // 메모리에 유지한 세션을 사용합니다.
  }
  return fallback;
}

function active(session: LandingSession | undefined, now: number) {
  return (
    session && now >= session.lastActivity && now - session.lastActivity < landingSessionTimeoutMs
  );
}

export async function landingSession(): Promise<LandingSession> {
  const now = Date.now();
  const stored = storedSession();
  if (stored && active(stored, now)) return touch(stored, now);

  function start() {
    // 동시에 열린 탭이 세션을 발급했다면 같은 세션으로 시작합니다.
    const time = Date.now();
    const other = storedSession();
    if (other && active(other, time)) return touch(other, time);
    return touch(
      {
        sessionId: crypto.randomUUID(),
        device: window.matchMedia('(max-width: 767px)').matches ? 'mobile' : 'desktop',
        lastActivity: time,
      },
      time,
    );
  }

  try {
    if (navigator.locks) return await navigator.locks.request(key, start);
  } catch {
    // Web Locks를 제공하지 않는 환경은 저장소에서 다시 확인합니다.
  }
  return start();
}

export function landingSessionDeadline(session: LandingSession) {
  const stored = storedSession();
  const latest =
    stored?.sessionId === session.sessionId ? stored.lastActivity : session.lastActivity;
  return Math.max(session.lastActivity, latest) + landingSessionTimeoutMs;
}

// 조회·사용자 입력·스크롤·전경 복귀만 세션을 연장합니다. 주기적인 체류 전송은 제외합니다.
export function observeLandingActivity(onActivity: (session: LandingSession) => void) {
  let observing = true;
  let scrollTimer: ReturnType<typeof setTimeout> | undefined;

  function activity() {
    if (!document.hidden)
      void landingSession().then((session) => {
        if (observing && !document.hidden) onActivity(session);
      });
  }

  function scroll() {
    if (scrollTimer === undefined) {
      activity();
      scrollTimer = setTimeout(() => {
        scrollTimer = undefined;
      }, 250);
    }
  }

  activity();
  document.addEventListener('visibilitychange', activity);
  document.addEventListener('pointerdown', activity, true);
  document.addEventListener('keydown', activity, true);
  document.addEventListener('input', activity, true);
  window.addEventListener('scroll', scroll, { passive: true });
  return () => {
    observing = false;
    clearTimeout(scrollTimer);
    document.removeEventListener('visibilitychange', activity);
    document.removeEventListener('pointerdown', activity, true);
    document.removeEventListener('keydown', activity, true);
    document.removeEventListener('input', activity, true);
    window.removeEventListener('scroll', scroll);
  };
}
