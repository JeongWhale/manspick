// 운영 앱이 허용한 촬영 한 건을 실제 고객 화면 컴포넌트로 읽기 전용 표시합니다.
'use client';

import { useEffect, useRef, useState } from 'react';
import type { CustomerPreviewDTO } from '@manspick/contracts';
import { Notice } from '@manspick/design-system/components';
import { CustomerShell, KakaoButton, kakaoChannelUrl } from '../shell';
import { Survey, SurveyComplete } from '../survey';
import { CustomerHome } from './customer-home';
import { PaymentView } from './payment';
import { PlanView, PreparationView, ShootDayView } from './preparation';
import { sceneSteps, type CustomerScene } from './journey';

function adminOrigin() {
  const { protocol, hostname } = window.location;
  if (protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname))
    return `http://${hostname}:3002`;
  return process.env.NEXT_PUBLIC_ADMIN_APP_ORIGIN;
}

export function StaffPreview() {
  const [data, setData] = useState<Pick<CustomerPreviewDTO, 'shoot' | 'overview'>>();
  const [scene, setScene] = useState<CustomerScene>('home');
  const [page, setPage] = useState(1);
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const requested = useRef(new Set<string>());

  useEffect(() => {
    const origin = adminOrigin();
    const embedded = Boolean(
      origin &&
      window.parent !== window &&
      document.referrer &&
      new URL(document.referrer).origin === origin,
    );
    if (!origin || !embedded) return;
    const objectUrls = new Map<string, string>();
    function receive(event: MessageEvent) {
      if (event.source !== window.parent || event.origin !== origin) return;
      if (event.data?.type === 'customer-preview') {
        setData({ shoot: event.data.shoot, overview: event.data.overview });
      } else if (
        event.data?.type === 'customer-preview-photo' &&
        requested.current.has(event.data.id) &&
        event.data.blob instanceof Blob &&
        !objectUrls.has(event.data.id)
      ) {
        const url = URL.createObjectURL(event.data.blob);
        objectUrls.set(event.data.id, url);
        setPhotos(Object.fromEntries(objectUrls));
      }
    }
    window.addEventListener('message', receive);
    window.parent.postMessage({ type: 'customer-preview-ready' }, origin);
    return () => {
      window.removeEventListener('message', receive);
      for (const url of objectUrls.values()) URL.revokeObjectURL(url);
    };
  }, []);

  useEffect(() => {
    const origin = adminOrigin();
    if (!data || !origin || scene !== 'survey' || page !== 1) return;
    for (const asset of data.shoot.uploads) {
      if (asset.kind !== 'survey' || requested.current.has(asset.id)) continue;
      requested.current.add(asset.id);
      window.parent.postMessage({ type: 'customer-preview-photo', id: asset.id }, origin);
    }
  }, [data, scene, page]);

  if (!data)
    return (
      <CustomerShell>
        <Notice>로그인한 운영 앱의 고객 상세에서 미리보기를 열어주세요.</Notice>
      </CustomerShell>
    );

  const navigate = (next: CustomerScene) => {
    const origin = adminOrigin();
    if (origin) window.parent.postMessage({ type: 'customer-preview-refresh' }, origin);
    if (next === 'survey') setPage(1);
    setScene(next);
    window.scrollTo(0, 0);
  };
  const help = () => window.open(kakaoChannelUrl, '_blank', 'noopener,noreferrer');
  const props = {
    shoot: data.shoot,
    readOnly: true,
    busy: false,
    onAction: async () => false,
    onUpload: async () => null,
    onHelp: help,
    onNavigate: navigate,
  };
  const surveyShoot = {
    ...data.shoot,
    uploads: data.shoot.uploads.map((asset) => ({ ...asset, url: photos[asset.id] ?? '' })),
  };
  return (
    <CustomerShell
      onHome={() => navigate('home')}
      onBack={scene === 'home' ? undefined : () => navigate('home')}
      step={sceneSteps[scene]}
      footer={scene === 'home' && <KakaoButton onClick={help} />}
    >
      <Notice>고객 페이지 미리보기 · 읽기 전용</Notice>
      {scene === 'home' && (
        <CustomerHome shoot={data.overview} onNavigate={navigate} onHelp={help} />
      )}
      {scene === 'payment' && (
        <PaymentView {...props} refreshing={false} onRefresh={async () => navigate('payment')} />
      )}
      {scene === 'survey' && (
        <Survey
          {...props}
          shoot={surveyShoot}
          active
          page={page}
          onPageChange={setPage}
          onSaveSurvey={async () => null}
        />
      )}
      {scene === 'survey-complete' && <SurveyComplete {...props} shoot={surveyShoot} />}
      {scene === 'preparation' && <PreparationView {...props} />}
      {scene === 'plan' && <PlanView {...props} />}
      {scene === 'shoot-day' && <ShootDayView {...props} />}
    </CustomerShell>
  );
}
