// Figma ⑤ 로그인 화면: 이메일 로그인, 카카오·네이버·구글 간편 로그인, 결제 흐름에서 온 경우 비회원 결제와 단계 표시를 보여줍니다.
'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Button, Notice } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { Dialog, FlowStepper, TextField } from '@manspick/design-system/patterns';
import type { CustomerSigninOptionsDTO, CustomerSigninResultDTO } from '@manspick/contracts';
import { api } from '@manspick/web/client';
import { CustomerShell, kakaoChannelUrl } from '../shell';
import auth from './auth.module.css';
import styles from './customer-login.module.css';
import { afterLoginUrl, nextUrl, rememberNext } from './login-next';
import { socialModeKey } from './social-return';
import { SocialButtons, providerLabels, type LoginProvider } from './social-buttons';

const recentProviderKey = 'manspick-login-provider';
const flowSteps = ['패키지', '로그인', '결제'] as const;
const accounts = [
  { digits: '1001', label: '설문 작성 계정', icon: 'solar/document-text-bold' },
  { digits: '1002', label: '촬영 준비 계정', icon: 'solar/camera-minimalistic-bold' },
] as const;
const benefits = [
  {
    icon: 'solar/route-bold',
    title: '촬영 진행 순서 한눈에',
    text: '결제부터 결과물까지 지금 단계를 바로 확인해요',
  },
  {
    icon: 'solar/gallery-bold',
    title: '최종 보정본 장기 보관',
    text: '보정이 끝난 사진을 언제든 다시 내려받을 수 있어요',
  },
  {
    icon: 'solar/hanger-bold',
    title: '패션 컨설팅 기록 보존',
    text: '컨설팅을 받으면 신체 데이터와 결과지를 보관해요',
  },
] as const;

function rememberProvider(provider: string) {
  try {
    localStorage.setItem(recentProviderKey, provider);
  } catch {
    // 최근 로그인 방법 저장은 선택 사항입니다.
  }
}

export function CustomerLogin({
  demoEnabled,
  next,
}: {
  demoEnabled: boolean;
  next: string | null;
}) {
  const [demoProvider, setDemoProvider] = useState<LoginProvider | null>(null);
  const [benefitsOpen, setBenefitsOpen] = useState(false);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const [connected, setConnected] = useState<LoginProvider[]>();
  const [startError, setStartError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestError, setGuestError] = useState('');

  useEffect(() => {
    // 소셜 인증·가입 화면을 거쳐도 결제 화면으로 돌아오도록 next를 보관합니다.
    rememberNext(next);
  }, [next]);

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
  async function startSignin(method: LoginProvider) {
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

  function selectProvider(method: LoginProvider) {
    setError('');
    if (connected?.includes(method)) void startSignin(method);
    else setDemoProvider(method);
  }

  async function emailLogin(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    if (!email.trim() || !password) {
      setLoginError('이메일과 비밀번호를 입력해주세요.');
      return;
    }
    setPending('email');
    setLoginError('');
    try {
      await api<CustomerSigninResultDTO>('/auth/customer/login', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      rememberProvider('email');
      window.location.replace(afterLoginUrl());
    } catch (failure) {
      setLoginError((failure as Error).message);
      setPending('');
    }
  }

  function continueAsGuest(event: FormEvent) {
    event.preventDefault();
    if (!next) return;
    const phone = guestPhone.replace(/\D/g, '');
    if (!guestName.trim() || !/^01\d{8,9}$/.test(phone)) {
      setGuestError('이름과 휴대전화 번호를 확인해주세요.');
      return;
    }
    rememberNext(null);
    const url = new URL(nextUrl(next), window.location.href);
    url.searchParams.set('guest', '1');
    // 이름·번호는 서버 기록에 남지 않도록 주소의 # 뒤에만 실어 보냅니다.
    url.hash = new URLSearchParams({ name: guestName.trim(), tel: phone }).toString();
    window.location.assign(url.toString());
  }

  async function signIn(last4: string) {
    if (!demoProvider || pending) return;
    setPending(last4);
    setError('');
    try {
      await api('/auth/customer/demo', { method: 'POST', body: JSON.stringify({ last4 }) });
      rememberProvider(demoProvider);
      window.location.replace(afterLoginUrl());
    } catch (failure) {
      setError((failure as Error).message);
      setPending('');
    }
  }

  const socialDisabled = connected === undefined || Boolean(pending);
  return (
    <CustomerShell
      className={styles.shell}
      progress={next ? <FlowStepper steps={flowSteps} current={2} /> : undefined}
    >
      <section className={`${auth.card} ${styles.loginCard}`} aria-labelledby="login-title">
        <div className={auth.heading}>
          <h1 id="login-title">로그인</h1>
          <p>새로운 내 모습을 찾을 준비 되셨나요?</p>
          <button
            type="button"
            className={styles.benefitLink}
            onClick={() => setBenefitsOpen(true)}
          >
            <Icon name="solar/question-circle-bold" size={14} />
            <span>회원가입하면 뭐가 좋나요?</span>
          </button>
        </div>
        <form className={styles.emailForm} onSubmit={(event) => void emailLogin(event)} noValidate>
          <TextField
            label="이메일"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="example@email.com"
            className={auth.input}
            value={email}
            onValueChange={setEmail}
            disabled={Boolean(pending)}
          />
          <TextField
            label="비밀번호"
            name="password"
            type="password"
            autoComplete="current-password"
            placeholder="비밀번호 입력"
            className={auth.input}
            value={password}
            onValueChange={setPassword}
            disabled={Boolean(pending)}
          />
          <Button
            type="submit"
            fullWidth
            className={auth.button}
            loading={pending === 'email'}
            disabled={Boolean(pending)}
          >
            로그인
          </Button>
          {loginError && <Notice tone="error">{loginError}</Notice>}
          <p className={styles.links}>
            <Link href="/user/signup?method=email">이메일로 회원가입</Link>
            <span aria-hidden="true" />
            <a href={kakaoChannelUrl} target="_blank" rel="noopener noreferrer">
              비밀번호 찾기
            </a>
          </p>
        </form>
        <p className={styles.divider}>
          <span>또는 간편 로그인</span>
        </p>
        <SocialButtons disabled={socialDisabled} pending={pending} onSelect={selectProvider} />
        {startError && <Notice tone="error">{startError}</Notice>}
      </section>
      {next && (
        <>
          <p className={styles.divider}>
            <span>또는</span>
          </p>
          <form
            className={`${auth.card} ${styles.guestCard}`}
            aria-labelledby="guest-title"
            onSubmit={continueAsGuest}
            noValidate
          >
            <h2 id="guest-title">비회원 결제</h2>
            <p className={styles.guestNote}>
              일정 확정·촬영 안내를 이 번호로 드려요. 비회원 결제는 계정에 연결되지 않아요.
            </p>
            <TextField
              label="이름"
              name="guest-name"
              autoComplete="name"
              maxLength={40}
              placeholder="홍길동"
              className={auth.input}
              value={guestName}
              onValueChange={setGuestName}
            />
            <TextField
              label="연락처"
              name="guest-tel"
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={13}
              placeholder="010-0000-0000"
              className={auth.input}
              value={guestPhone}
              onValueChange={setGuestPhone}
            />
            {guestError && <Notice tone="error">{guestError}</Notice>}
            <Button
              type="submit"
              variant="secondary"
              fullWidth
              className={`${auth.button} ${styles.guestButton}`}
            >
              비회원으로 계속
            </Button>
          </form>
        </>
      )}
      <p className={styles.guestLookup}>
        <span>이미 비회원으로 결제하셨나요?</span>
        <a href={kakaoChannelUrl} target="_blank" rel="noopener noreferrer">
          비회원 예약 조회
        </a>
      </p>
      <Dialog
        presentation="sheet"
        open={benefitsOpen}
        onOpenChange={setBenefitsOpen}
        title="회원이 되면 이런 점이 좋아요"
        description="카카오·네이버·구글 계정으로 바로 시작할 수 있어요."
      >
        <ul className={styles.benefits}>
          {benefits.map(({ icon, title, text }) => (
            <li key={title}>
              <span className={styles.benefitIcon}>
                <Icon name={icon} size={20} />
              </span>
              <span>
                <strong>{title}</strong>
                <span>{text}</span>
              </span>
            </li>
          ))}
        </ul>
        <SocialButtons
          disabled={socialDisabled}
          pending={pending}
          onSelect={(method) => {
            setBenefitsOpen(false);
            selectProvider(method);
          }}
        />
      </Dialog>
      <Dialog
        className={styles.dialog}
        open={demoProvider !== null}
        onOpenChange={(open) => {
          if (!open) setDemoProvider(null);
        }}
        title={demoProvider ? `${providerLabels[demoProvider]} 로그인 안내` : '로그인 안내'}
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
