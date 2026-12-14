// 처음 가입한 카카오·구글 계정을 주문할 때 입력한 휴대전화 번호로 확인하고 촬영 예약에 연결합니다.
'use client';

import { useState, type FormEvent } from 'react';
import type { CustomerSignupCodeDTO } from '@manspick/contracts';
import { Button, ButtonLink, Notice } from '@manspick/design-system/components';
import { SectionHeader, TextField } from '@manspick/design-system/patterns';
import { ApiError, api } from '@manspick/web/client';
import { CustomerShell } from '../shell';
import styles from './customer-signup.module.css';
import { customerPath } from './routes';

// 이 오류가 나면 같은 가입 요청으로는 진행할 수 없어 로그인부터 다시 시작해야 합니다.
const restartCodes = new Set(['SIGNUP_EXPIRED', 'SIGNUP_LOCKED', 'TOO_MANY_CODES']);

export function CustomerSignup() {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState<CustomerSignupCodeDTO>();
  const [pending, setPending] = useState<'code' | 'verify' | ''>('');
  const [error, setError] = useState('');
  const [restart, setRestart] = useState(false);

  function fail(failure: unknown) {
    setError((failure as Error).message);
    setRestart(failure instanceof ApiError && restartCodes.has(failure.code));
    setPending('');
  }

  async function requestCode(event?: FormEvent) {
    event?.preventDefault();
    if (pending) return;
    setPending('code');
    setError('');
    try {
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
    if (pending) return;
    setPending('verify');
    setError('');
    try {
      await api('/auth/customer/signup/verify', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });
      window.location.replace(customerPath(undefined, 'home'));
    } catch (failure) {
      fail(failure);
    }
  }

  return (
    <CustomerShell className={styles.shell}>
      <section className={styles.panel} aria-label="회원가입 휴대전화 확인">
        <SectionHeader
          eyebrow="회원가입"
          title="주문한 번호를 확인해주세요"
          description="주문할 때 입력한 휴대전화 번호로 인증번호를 보내드려요. 확인이 끝나면 촬영 예약과 계정이 연결돼요."
        />
        <form className={styles.form} onSubmit={(event) => void requestCode(event)}>
          <TextField
            label="휴대전화 번호"
            name="phone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            placeholder="01012345678"
            maxLength={13}
            required
            value={phone}
            onValueChange={(value) => {
              setPhone(value);
              setSent(undefined);
            }}
            disabled={pending !== '' || restart}
          />
          <Button
            type="submit"
            variant={sent ? 'secondary' : 'primary'}
            fullWidth
            loading={pending === 'code'}
            disabled={pending !== '' || restart || !phone.trim()}
          >
            {sent ? '인증번호 다시 받기' : '인증번호 받기'}
          </Button>
        </form>
        {sent && (
          <form className={styles.form} onSubmit={(event) => void verify(event)}>
            <Notice tone="info">
              주문한 번호라면 카카오톡으로 인증번호가 도착해요. 5분 안에 입력해주세요.
            </Notice>
            {sent.developmentCode && (
              <Notice tone="warning">로컬 시연용 인증번호: {sent.developmentCode}</Notice>
            )}
            <TextField
              label="인증번호 6자리"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              required
              value={code}
              onValueChange={(value) => setCode(value.replace(/\D/g, ''))}
              disabled={pending !== '' || restart}
            />
            <Button
              type="submit"
              fullWidth
              loading={pending === 'verify'}
              disabled={pending !== '' || restart || code.length !== 6}
            >
              확인하고 가입하기
            </Button>
          </form>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        {restart && <ButtonLink href="/user/login">로그인 화면으로</ButtonLink>}
      </section>
    </CustomerShell>
  );
}
