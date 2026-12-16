// 공통 로그인 화면에서 연결된 카카오·네이버·구글 계정으로 가입·로그인하고, 연결 전에는 테스트 계정을 선택하게 합니다.
'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { googleSignInLogo, sourceImages } from '@manspick/design-system/assets';
import { Badge, Button, Notice } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { Dialog, SectionHeader } from '@manspick/design-system/patterns';
import type { CustomerSigninOptionsDTO } from '@manspick/contracts';
import { api } from '@manspick/web/client';
import { CustomerShell } from '../shell';
import styles from './customer-login.module.css';
import { customerPath } from './routes';
import { socialModeKey } from './social-return';

const providers = { kakao: '카카오톡', naver: '네이버', google: '구글' } as const;
type Provider = keyof typeof providers;
const recentProviderKey = 'manspick-login-provider';
const portrait = sourceImages['location-3.jpg'];
const accounts = [
  { digits: '1001', label: '설문 작성 계정', icon: 'solar/document-text-bold' },
  { digits: '1002', label: '촬영 준비 계정', icon: 'solar/camera-minimalistic-bold' },
] as const;

function subscribeToRecentProvider(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

function readRecentProvider() {
  try {
    return localStorage.getItem(recentProviderKey);
  } catch {
    return null;
  }
}

export function CustomerLogin({ demoEnabled }: { demoEnabled: boolean }) {
  const [provider, setProvider] = useState<Provider | null>(null);
  const recent = useSyncExternalStore(
    subscribeToRecentProvider,
    readRecentProvider,
    () => undefined,
  );
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [connected, setConnected] = useState<Provider[]>();
  const [startError, setStartError] = useState('');

  useEffect(() => {
    let active = true;
    api<CustomerSigninOptionsDTO>('/auth/customer/signin')
      .then(({ providers }) => {
        if (active) setConnected(providers);
      })
      .catch(() => {
        // 연결 정보를 읽지 못하면 기존 안내 모달로 이어갑니다.
        if (active) setConnected([]);
      });
    return () => {
      active = false;
    };
  }, []);

  // 연결된 제공자는 인증 화면으로 보내고, 돌아오면 가입 여부에 따라 로그인하거나 번호를 확인합니다.
  async function startSignin(method: Provider) {
    setPending(method);
    setStartError('');
    try {
      const { url } = await api<{ url: string }>(`/auth/customer/signin/${method}/start`, {
        method: 'POST',
        body: '{}',
      });
      sessionStorage.removeItem('manspick-social-return');
      sessionStorage.setItem(socialModeKey, 'signin');
      window.location.assign(url);
    } catch (failure) {
      setStartError((failure as Error).message);
      setPending('');
    }
  }

  async function signIn(last4: string) {
    if (!provider || pending) return;
    setPending(last4);
    setError('');
    try {
      await api('/auth/customer/demo', { method: 'POST', body: JSON.stringify({ last4 }) });
      try {
        localStorage.setItem(recentProviderKey, provider);
      } catch {
        // 최근 로그인 방법 저장은 선택 사항입니다.
      }
      window.location.replace(customerPath(undefined, 'home'));
    } catch (failure) {
      setError((failure as Error).message);
      setPending('');
    }
  }

  return (
    <CustomerShell className={styles.shell}>
      <section className={styles.panel} aria-label="고객 로그인">
        <picture className={styles.portrait}>
          <source
            srcSet={portrait.srcSet}
            sizes="(min-width: 800px) 460px, (min-width: 520px) 480px, 100vw"
          />
          <Image
            src={portrait.src}
            width={portrait.width}
            height={portrait.height}
            alt=""
            loading="eager"
            fetchPriority="high"
            unoptimized
          />
        </picture>
        <div className={styles.form}>
          <SectionHeader
            className={styles.heading}
            title="맨즈픽 로그인"
            description={
              connected?.length
                ? '촬영 일정과 준비 사항을 확인하세요. 처음이라면 카카오·네이버·구글 계정으로 바로 가입할 수 있어요.'
                : '촬영 일정과 준비 사항을 확인하세요.'
            }
          />
          <div className={styles.methods}>
            {(['kakao', 'naver', 'google'] as const).map((method) => (
              <Button
                key={method}
                fullWidth
                variant={method === 'google' ? 'secondary' : method}
                className={method === 'google' ? styles.google : undefined}
                leadingIcon={
                  method === 'kakao' ? (
                    <Icon name="ri/kakao-talk-fill" size={20} />
                  ) : method === 'naver' ? (
                    <Icon name="si/naver" size={14} />
                  ) : (
                    <Image src={googleSignInLogo} width={20} height={20} alt="" unoptimized />
                  )
                }
                trailingIcon={
                  recent === method && (
                    <Badge>
                      <span id="recent-provider">최근 로그인</span>
                    </Badge>
                  )
                }
                aria-labelledby={`login-${method}`}
                aria-describedby={recent === method ? 'recent-provider' : undefined}
                disabled={recent === undefined || connected === undefined || Boolean(pending)}
                loading={pending === method}
                onClick={() => {
                  setError('');
                  if (connected?.includes(method)) void startSignin(method);
                  else setProvider(method);
                }}
              >
                <span id={`login-${method}`}>{providers[method]} 로그인</span>
              </Button>
            ))}
            {startError && <Notice tone="error">{startError}</Notice>}
          </div>
        </div>
      </section>
      <Dialog
        className={styles.dialog}
        open={provider !== null}
        onOpenChange={(open) => {
          if (!open) setProvider(null);
        }}
        title={provider ? `${providers[provider]} 로그인 안내` : '로그인 안내'}
        description={
          demoEnabled
            ? '아직 소셜 로그인이 연동되지 않았어요. 테스트할 계정의 전화번호 뒤 4자리를 눌러주세요. 다른 분과 함께 쓰는 계정이니 예시 정보만 입력해주세요.'
            : '아직 소셜 로그인이 연동되지 않았어요. 테스트 계정은 테스트 환경에서 이용할 수 있어요.'
        }
      >
        {demoEnabled && (
          <div className={styles.accounts}>
            {accounts.map(({ digits, label, icon }) => (
              <Button
                key={digits}
                className={styles.account}
                variant="secondary"
                leadingIcon={
                  <span className={styles.accountIcon}>
                    <Icon name={icon} size={20} />
                  </span>
                }
                trailingIcon={<Icon name="arrow" size={18} />}
                disabled={Boolean(pending)}
                loading={pending === digits}
                onClick={() => void signIn(digits)}
              >
                <span className={styles.accountText}>
                  <strong>{digits}</strong>
                  <span>{label}</span>
                </span>
              </Button>
            ))}
            {error && <Notice tone="error">{error}</Notice>}
          </div>
        )}
      </Dialog>
    </CustomerShell>
  );
}
