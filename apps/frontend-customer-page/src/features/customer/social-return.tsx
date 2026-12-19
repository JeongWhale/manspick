// 제공자의 일회용 코드로 공통 로그인의 가입·로그인을 마치거나, 기존 예약 세션에 계정을 연결합니다.
'use client';

import { useEffect, useRef, useState } from 'react';
import type { CustomerSigninResultDTO } from '@manspick/contracts';
import { api } from '@manspick/web/client';
import { ButtonLink, Loading, Notice } from '@manspick/design-system/components';
import { afterLoginUrl } from './login-next';
import { customerPath } from './routes';
import { CustomerShell } from '../shell';

export const socialModeKey = 'manspick-social-mode';
export const signupPath = '/user/signup';

function rememberProvider(provider: string) {
  try {
    localStorage.setItem('manspick-login-provider', provider);
  } catch {
    // 최근 로그인 방법 저장은 선택 사항입니다.
  }
}

export function SocialReturn({ provider }: { provider: string }) {
  const started = useRef(false);
  const [error, setError] = useState('');
  const [signin, setSignin] = useState(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    async function finish() {
      const query = new URLSearchParams(window.location.search);
      const token = sessionStorage.getItem('manspick-social-return');
      const mode = sessionStorage.getItem(socialModeKey);
      sessionStorage.removeItem(socialModeKey);
      history.replaceState(null, '', window.location.pathname);
      const body = JSON.stringify({ code: query.get('code'), state: query.get('state') });
      if (!token) {
        setSignin(true);
        if (mode !== 'signin' || !query.get('code') || !query.get('state'))
          throw new Error('로그인을 완료하지 못했습니다. 로그인 화면에서 다시 시도해주세요.');
        const result = await api<CustomerSigninResultDTO>(
          '/auth/customer/signin/' + provider + '/finish',
          { method: 'POST', body },
        );
        rememberProvider(provider);
        window.location.replace(result.status === 'signed-in' ? afterLoginUrl() : signupPath);
        return;
      }
      if (!query.get('code') || !query.get('state'))
        throw new Error('로그인을 완료하지 못했습니다. 기존 예약 링크에서 다시 시도해주세요.');
      await api('/auth/customer/social/' + provider + '/finish', { method: 'POST', body });
      sessionStorage.removeItem('manspick-social-return');
      sessionStorage.setItem('manspick-social-resume', token);
      rememberProvider(provider);
      window.location.replace(customerPath(token, 'home'));
    }
    finish().catch((e: Error) => setError(e.message));
  }, [provider]);
  if (!error)
    return (
      <CustomerShell>
        <Loading />
      </CustomerShell>
    );
  return (
    <CustomerShell>
      <Notice tone="error">{error}</Notice>
      {signin && <ButtonLink href="/user/login">로그인 화면으로</ButtonLink>}
    </CustomerShell>
  );
}
