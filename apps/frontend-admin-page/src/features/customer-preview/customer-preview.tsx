// 직원 세션은 운영 앱에 두고 고객 앱의 미리보기 프레임에 조회 결과만 전달합니다.
'use client';

import { useEffect, useRef, useState } from 'react';
import type { CustomerPreviewDTO } from '@manspick/contracts';
import { Loading, Notice } from '@manspick/design-system/components';
import { api } from '@manspick/web/client';
import styles from './customer-preview.module.css';

export function CustomerPreview({ shootId }: { shootId: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [origin, setOrigin] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let latest: CustomerPreviewDTO | undefined;
    let version = 0;
    const controller = new AbortController();
    const path = `/shoots/${encodeURIComponent(shootId)}/customer-preview`;
    const send = (message: unknown) => {
      if (latest) frame.current?.contentWindow?.postMessage(message, latest.customerOrigin);
    };

    async function refresh() {
      const revision = ++version;
      try {
        const data = await api<CustomerPreviewDTO>(path, { signal: controller.signal });
        if (controller.signal.aborted || revision !== version) return;
        latest = data;
        setOrigin(data.customerOrigin);
        setError('');
        send({ type: 'customer-preview', overview: data.overview, shoot: data.shoot });
      } catch (cause) {
        if (controller.signal.aborted || revision !== version) return;
        latest = undefined;
        setOrigin('');
        setError((cause as Error).message);
      }
    }

    async function receive(event: MessageEvent) {
      if (
        !latest ||
        event.origin !== latest.customerOrigin ||
        event.source !== frame.current?.contentWindow
      )
        return;
      if (event.data?.type === 'customer-preview-ready') {
        send({ type: 'customer-preview', overview: latest.overview, shoot: latest.shoot });
      } else if (event.data?.type === 'customer-preview-refresh') {
        await refresh();
      } else if (event.data?.type === 'customer-preview-photo') {
        const photo = latest.shoot.uploads.find(
          (item) => item.id === event.data.id && item.kind === 'survey',
        );
        if (!photo) return;
        try {
          const response = await fetch(`/api${path}/photos/${encodeURIComponent(photo.id)}`, {
            cache: 'no-store',
            signal: controller.signal,
          });
          if (!response.ok) return;
          send({ type: 'customer-preview-photo', id: photo.id, blob: await response.blob() });
        } catch {
          // 원본 사진은 로그인한 운영 앱에서 다시 열 수 있습니다.
        }
      }
    }

    const checkVisible = () => {
      if (!document.hidden) void refresh();
    };
    void refresh();
    const timer = window.setInterval(checkVisible, 30000);
    window.addEventListener('message', receive);
    window.addEventListener('focus', checkVisible);
    window.addEventListener('pageshow', checkVisible);
    document.addEventListener('visibilitychange', checkVisible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener('message', receive);
      window.removeEventListener('focus', checkVisible);
      window.removeEventListener('pageshow', checkVisible);
      document.removeEventListener('visibilitychange', checkVisible);
    };
  }, [shootId]);

  return (
    <main id="main" className={styles.preview}>
      {error ? (
        <Notice tone="error">
          {error} <a href={`/shoots/${encodeURIComponent(shootId)}`}>고객 상세 열기</a>
        </Notice>
      ) : origin ? (
        <iframe
          ref={frame}
          src={origin + '/staff-preview'}
          title="고객 페이지 미리보기"
          referrerPolicy="origin"
        />
      ) : (
        <Loading />
      )}
    </main>
  );
}
