// 랜딩 홈에서 보이는 한 섹션의 체류 시간과 이름이 지정된 조작만 익명으로 집계합니다.
import { landingSectionLabels, landingTargetLabels } from '@manspick/domain';
import {
  landingSession,
  landingSessionDeadline,
  observeLandingActivity,
  trackEvent,
} from '@manspick/web/client';
import type { LandingSession } from '@manspick/web/client';

const sectionSelector = 'main > section[id], #footer';

export function attachLandingAnalytics(root: HTMLElement) {
  const sections = Array.from(root.querySelectorAll(sectionSelector)).filter((element) =>
    Object.hasOwn(landingSectionLabels, element.id),
  );
  const viewed = new Set<string>();
  const durations = new Map<string, number>();
  let pageViewId = '';
  let session: LandingSession | undefined;
  let ended = false;
  let current = '';
  let modalOrigin = '';
  let began: number | null = null;
  let frame = 0;

  function send(
    event: string,
    detail: { section?: string; target?: string; durationMs?: number } = {},
  ) {
    if (session)
      trackEvent(event, {
        sessionId: session.sessionId,
        device: session.device,
        pageViewId,
        ...detail,
      });
  }

  function reach(section: string) {
    if (viewed.has(section)) return;
    viewed.add(section);
    send('section_view', { section });
  }

  function pause() {
    if (began === null || !session) return;
    const until = Math.min(Date.now(), landingSessionDeadline(session));
    durations.set(current, (durations.get(current) ?? 0) + Math.max(0, until - began));
    began = null;
  }

  function flush() {
    pause();
    for (const [section, elapsed] of durations) {
      const durationMs = Math.min(86_400_000, Math.round(elapsed));
      if (durationMs > 0) send('section_dwell', { section, durationMs });
    }
    durations.clear();
  }

  function visibleSection() {
    if (modalOrigin && root.querySelector('[role="dialog"][aria-hidden="false"]'))
      return modalOrigin;
    // 짧은 푸터는 스크롤 끝에서도 화면 중앙에 닿지 않을 수 있습니다.
    const footer = sections.at(-1);
    if (footer?.id === 'footer' && footer.getBoundingClientRect().bottom <= window.innerHeight + 1)
      return 'footer';
    const center = window.innerHeight * 0.45;
    for (const node of sections) {
      const rect = node.getBoundingClientRect();
      if (rect.top <= center && rect.bottom > center) return node.id;
    }
    return '';
  }

  function sample() {
    if (ended || document.hidden || !session) return;
    if (Date.now() >= landingSessionDeadline(session)) {
      pause();
      return;
    }
    const next = visibleSection();
    if (!next) {
      pause();
      return;
    }
    if (!pageViewId) {
      pageViewId = crypto.randomUUID();
      send('landing_visit');
    }
    if (current !== next) {
      pause();
      current = next;
      reach(current);
    }
    began ??= Date.now();
  }

  function resume(next: LandingSession) {
    if (ended || document.hidden) return;
    if (session && next.sessionId !== session.sessionId) {
      flush();
      viewed.clear();
      current = '';
    }
    session = next;
    sample();
  }

  function queue() {
    if (!frame && !document.hidden && !ended)
      frame = requestAnimationFrame(() => {
        frame = 0;
        sample();
      });
  }

  async function click(event: MouseEvent) {
    const control =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-analytics-target]')
        : null;
    const target = control?.dataset.analyticsTarget;
    if (
      !control ||
      !target ||
      !Object.hasOwn(landingTargetLabels, target) ||
      ended ||
      document.hidden
    )
      return;
    resume(await landingSession());
    const section = control.closest(sectionSelector)?.id ?? current;
    if (!pageViewId || !Object.hasOwn(landingSectionLabels, section)) return;
    // 작은 화면에서는 섹션 일부만 보이는 상태에서도 해당 버튼을 누를 수 있습니다.
    reach(section);
    if (
      ['lead-open', 'business-open', 'team-influencer', 'team-retouch', 'team-hair'].includes(
        target,
      )
    )
      modalOrigin = section;
    send('section_click', { section, target });
  }

  function visibility() {
    if (document.hidden) flush();
  }

  function finish() {
    if (ended) return;
    ended = true;
    flush();
    if (current) send('section_exit', { section: current });
  }

  function restore(event: PageTransitionEvent) {
    if (!event.persisted || !ended) return;
    ended = false;
    pageViewId = '';
    current = '';
    modalOrigin = '';
    viewed.clear();
    if (!document.hidden) void landingSession().then(resume);
  }

  const layout = new ResizeObserver(queue);
  sections.forEach((section) => layout.observe(section));
  const modals = new MutationObserver(queue);
  root
    .querySelectorAll('#lead-modal, #team-modal, #biz-modal')
    .forEach((modal) => modals.observe(modal, { attributeFilter: ['aria-hidden'] }));
  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', queue);
  window.addEventListener('pagehide', finish);
  window.addEventListener('pageshow', restore);
  document.addEventListener('visibilitychange', visibility);
  root.addEventListener('click', click, true);
  const stopActivity = observeLandingActivity(resume);
  const heartbeat = window.setInterval(() => {
    if (document.hidden || ended) return;
    flush();
    sample();
  }, 30_000);
  queue();
  return () => {
    finish();
    stopActivity();
    clearInterval(heartbeat);
    cancelAnimationFrame(frame);
    layout.disconnect();
    modals.disconnect();
    window.removeEventListener('scroll', queue);
    window.removeEventListener('resize', queue);
    window.removeEventListener('pagehide', finish);
    window.removeEventListener('pageshow', restore);
    document.removeEventListener('visibilitychange', visibility);
    root.removeEventListener('click', click, true);
  };
}
