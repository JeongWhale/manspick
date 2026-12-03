// 화면이 실제로 열렸을 때 세션별로 맞춤설계·결제 단계와 상담 이동을 기록합니다.
import { useEffect, useRef } from 'react';
import { landingSession, observeLandingActivity, trackEvent } from '@manspick/web/client';

type Stage = 'design_start' | 'design_result' | 'reservation_start';

export function useLandingJourney(stage: Stage | null) {
  const recorded = useRef({ sessionId: '', stages: new Set<Stage>() });
  useEffect(() => {
    if (!stage) return;
    return observeLandingActivity(({ sessionId, device }) => {
      if (recorded.current.sessionId !== sessionId)
        recorded.current = { sessionId, stages: new Set() };
      function record(name: Stage) {
        if (recorded.current.stages.has(name)) return;
        recorded.current.stages.add(name);
        trackEvent(name, { sessionId, device });
      }
      // 상품 바로가기도 맞춤설계에 진입해 결과를 확인하는 경로입니다.
      if (stage === 'design_result') record('design_start');
      record(stage);
    });
  }, [stage]);
}

export async function trackConsult(target: 'result-kakao' | 'checkout-kakao') {
  const { sessionId, device } = await landingSession();
  trackEvent('consult_click', { sessionId, device, target });
}
