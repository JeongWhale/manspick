// 랜딩 상단바와 결제 화면이 함께 쓰는 고객 로그인 상태입니다. 서버 응답 전에는 로그인하지 않은 것으로 그립니다.
'use client';

import { useCallback, useEffect, useState } from 'react';
import type { LandingViewerDTO } from '@manspick/contracts';
import { api } from '@manspick/web/client';

const signedOut: LandingViewerDTO = { signedIn: false, member: null };

export function useLandingViewer() {
  const [viewer, setViewer] = useState<LandingViewerDTO>(signedOut);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void api<LandingViewerDTO>('/pay/viewer', { signal: controller.signal })
      .then(setViewer)
      .catch(() => {
        // 상태를 확인하지 못하면 로그인 버튼을 보여 줍니다.
      })
      .finally(() => {
        if (!controller.signal.aborted) setReady(true);
      });
    return () => controller.abort();
  }, []);

  // 고객 로그인만 끝냅니다. 실패하면 오류를 던져 화면이 안내하게 합니다.
  const signOut = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' });
    setViewer(signedOut);
  }, []);

  return { viewer, ready, signOut };
}
