// Figma ⑥ 소셜 회원가입(528:170)과 ⑥-b 이메일 회원가입(541:236): 이름·휴대전화 인증·동의를 받고, 이메일 가입은 이메일·비밀번호도 받습니다.
'use client';

import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import Link from 'next/link';
import type { CustomerSignupCodeDTO, CustomerSignupVerifyRequestDTO } from '@manspick/contracts';
import { Button, Notice } from '@manspick/design-system/components';
import { TextField } from '@manspick/design-system/patterns';
import { ApiError, api } from '@manspick/web/client';
import { CustomerShell } from '../shell';
import auth from './auth.module.css';
import { afterLoginUrl } from './login-next';

// 이 오류가 나면 같은 가입 요청으로는 진행할 수 없어 처음부터 다시 시작해야 합니다.
const restartCodes = new Set(['SIGNUP_EXPIRED', 'SIGNUP_LOCKED', 'TOO_MANY_CODES']);
const providerNames = { kakao: '카카오', naver: '네이버', google: '구글' } as const;
const legal = {
  terms: 'https://www.manspick.co.kr/terms.html',
  privacy: 'https://www.manspick.co.kr/privacy.html',
} as const;

function subscribeToStorage(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

function readProvider() {
  try {
    return localStorage.getItem('manspick-login-provider');
  } catch {
    return null;
  }
}

// 남은 인증 시간을 1초마다 다시 계산해 "4:52"처럼 보여줍니다.
function useRemaining(expiresAt: string | undefined) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  if (!expiresAt) return '';
  const seconds = Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function strongPassword(value: string) {
  return value.length >= 8 && /[A-Za-z]/.test(value) && /\d/.test(value);
}

export function CustomerSignup({ method }: { method: 'social' | 'email' }) {
  const email = method === 'email';
  const recent = useSyncExternalStore(subscribeToStorage, readProvider, () => null);
  const provider =
    recent && recent in providerNames ? (recent as keyof typeof providerNames) : null;
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [reveal, setReveal] = useState({ password: false, confirm: false });
  const [agreed, setAgreed] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [started, setStarted] = useState(false);
  const [sent, setSent] = useState<CustomerSignupCodeDTO>();
  const [pending, setPending] = useState<'code' | 'verify' | ''>('');
  const [error, setError] = useState('');
  const [restart, setRestart] = useState(false);
  const remaining = useRemaining(sent?.expiresAt);

  function fail(failure: unknown) {
    setError((failure as Error).message);
    const expired = failure instanceof ApiError && restartCodes.has(failure.code);
    if (expired && email) {
      // 이메일 가입은 이 화면에서 바로 새 가입 요청을 열 수 있습니다.
      setStarted(false);
      setSent(undefined);
      setCode('');
    } else setRestart(expired);
    setPending('');
  }

  async function requestCode() {
    if (pending || restart) return;
    if (!phone.trim()) {
      setError('휴대전화 번호를 입력해주세요.');
      return;
    }
    setPending('code');
    setError('');
    try {
      if (email && !started) {
        await api('/auth/customer/signup/email', { method: 'POST', body: '{}' });
        setStarted(true);
      }
      const result = await api<CustomerSignupCodeDTO>('/auth/customer/signup/code', {
        method: 'POST',
        body: JSON.stringify({ phone }),
      });
      setSent(result);
      setCode('');
      setPending('');
    } catch (failure) {
      fail(failure);
    }
  }

  async function verify(event: FormEvent) {
    event.preventDefault();
    if (pending || restart) return;
    const problem = !name.trim()
      ? '이름을 입력해주세요.'
      : email && !address.trim()
        ? '이메일을 입력해주세요.'
        : !sent
          ? '휴대전화 인증번호를 받아주세요.'
          : code.length !== 6
            ? '인증번호 6자리를 입력해주세요.'
            : email && !strongPassword(password)
              ? '비밀번호는 8자 이상, 영문·숫자를 섞어 주세요.'
              : email && password !== confirm
                ? '비밀번호가 일치하지 않아요.'
                : !agreed
                  ? '필수 약관에 동의해주세요.'
                  : '';
    if (problem) {
      setError(problem);
      return;
    }
    setPending('verify');
    setError('');
    try {
      const body: CustomerSignupVerifyRequestDTO = {
        code,
        name: name.trim(),
        termsConsent: true,
        privacyConsent: true,
        marketingConsent: marketing,
        ...(email && { email: address.trim(), password }),
      };
      await api('/auth/customer/signup/verify', { method: 'POST', body: JSON.stringify(body) });
      if (email)
        try {
          localStorage.setItem('manspick-login-provider', 'email');
        } catch {
          // 최근 로그인 방법 저장은 선택 사항입니다.
        }
      window.location.replace(afterLoginUrl());
    } catch (failure) {
      fail(failure);
    }
  }

  const locked = pending !== '' || restart;
  const matched = confirm !== '' && password === confirm;
  return (
    <CustomerShell>
      <form
        className={auth.card}
        aria-labelledby="signup-title"
        onSubmit={(event) => void verify(event)}
        noValidate
      >
        <div className={auth.heading}>
          <h1 id="signup-title">회원가입</h1>
          <p>{email ? '가입하면 바로 결제로 이어져요' : '휴대전화만 확인하면 가입이 끝나요'}</p>
        </div>
        <TextField
          label="이름"
          name="name"
          autoComplete="name"
          maxLength={40}
          required
          placeholder="홍길동"
          className={auth.input}
          hint={email ? undefined : <span className={auth.hint}>예약자 이름으로 쓰여요.</span>}
          value={name}
          onValueChange={setName}
          disabled={locked}
        />
        {email && (
          <TextField
            label="이메일"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            maxLength={254}
            required
            placeholder="hong@email.com"
            className={auth.input}
            hint={<span className={auth.hint}>로그인할 때 아이디로 써요.</span>}
            value={address}
            onValueChange={setAddress}
            disabled={locked}
          />
        )}
        <TextField
          label="휴대전화 번호"
          name="phone"
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          placeholder="010-1234-5678"
          maxLength={13}
          required
          className={auth.input}
          hint={
            sent && <span className={auth.hint}>인증번호를 보냈어요. 5분 안에 입력해주세요.</span>
          }
          value={phone}
          onValueChange={(value) => {
            setPhone(value);
            setSent(undefined);
          }}
          disabled={locked}
          trailing={
            <button
              type="button"
              className={auth.inlineAction}
              disabled={locked}
              onClick={() => void requestCode()}
            >
              {pending === 'code' ? '보내는 중' : sent ? '다시 받기' : '인증번호 받기'}
            </button>
          }
        />
        {sent?.developmentCode && (
          <Notice tone="warning">로컬 시연용 인증번호: {sent.developmentCode}</Notice>
        )}
        <TextField
          label="인증번호"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          required
          placeholder="6자리 숫자"
          className={`${auth.input} ${sent ? auth.active : ''}`}
          value={code}
          onValueChange={(value) => setCode(value.replace(/\D/g, ''))}
          disabled={locked || !sent}
          trailing={sent && <span aria-label={`남은 시간 ${remaining}`}>{remaining}</span>}
        />
        {email && (
          <>
            <TextField
              label="비밀번호"
              name="new-password"
              type={reveal.password ? 'text' : 'password'}
              autoComplete="new-password"
              maxLength={128}
              required
              className={auth.input}
              hint={<span className={auth.hint}>8자 이상, 영문·숫자를 섞어 주세요.</span>}
              value={password}
              onValueChange={setPassword}
              disabled={locked}
              trailing={
                <button
                  type="button"
                  className={`${auth.inlineAction} ${auth.reveal}`}
                  aria-pressed={reveal.password}
                  aria-label="비밀번호 보기"
                  onClick={() => setReveal((value) => ({ ...value, password: !value.password }))}
                >
                  {reveal.password ? '숨기기' : '보기'}
                </button>
              }
            />
            <TextField
              label="비밀번호 확인"
              name="confirm-password"
              type={reveal.confirm ? 'text' : 'password'}
              autoComplete="new-password"
              maxLength={128}
              required
              className={auth.input}
              hint={matched ? <span className={auth.match}>✓ 비밀번호가 일치해요</span> : undefined}
              error={confirm && !matched ? '비밀번호가 일치하지 않아요.' : undefined}
              value={confirm}
              onValueChange={setConfirm}
              disabled={locked}
              trailing={
                <button
                  type="button"
                  className={`${auth.inlineAction} ${auth.reveal}`}
                  aria-pressed={reveal.confirm}
                  aria-label="비밀번호 확인 보기"
                  onClick={() => setReveal((value) => ({ ...value, confirm: !value.confirm }))}
                >
                  {reveal.confirm ? '숨기기' : '보기'}
                </button>
              }
            />
          </>
        )}
        <label className={auth.consent}>
          <input
            type="checkbox"
            checked={agreed}
            onChange={(event) => setAgreed(event.target.checked)}
            disabled={locked}
          />
          <span>
            [필수]{' '}
            <a href={legal.terms} target="_blank" rel="noreferrer">
              이용약관
            </a>
            ·
            <a href={legal.privacy} target="_blank" rel="noreferrer">
              개인정보 수집·이용
            </a>{' '}
            동의
          </span>
        </label>
        <label className={auth.consent}>
          <input
            type="checkbox"
            checked={marketing}
            onChange={(event) => setMarketing(event.target.checked)}
            disabled={locked}
          />
          <span>[선택] 이벤트·할인 소식 받기 (카카오톡·문자)</span>
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <Button
          type="submit"
          fullWidth
          className={auth.button}
          loading={pending === 'verify'}
          disabled={locked}
        >
          가입하고 예약 이어가기
        </Button>
        <p className={auth.footer}>
          {email ? (
            <>
              <span>이미 계정이 있으신가요?</span>
              <Link href="/user/login">로그인</Link>
            </>
          ) : (
            <>
              <span>
                {provider
                  ? `${providerNames[provider]} 계정이 아닌가요?`
                  : '다른 계정으로 가입하시나요?'}
              </span>
              <Link href="/user/login">다른 방법으로 로그인</Link>
            </>
          )}
        </p>
      </form>
    </CustomerShell>
  );
}
