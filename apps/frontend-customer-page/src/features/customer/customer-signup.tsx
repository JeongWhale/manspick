// 처음 가입한 카카오·네이버·구글 계정의 이름·휴대전화와 가입 동의를 확인하고, 같은 번호의 예약이 있으면 계정에 연결합니다.
'use client';

import { useState, type FormEvent } from 'react';
import type { CustomerSignupCodeDTO, CustomerSignupVerifyRequestDTO } from '@manspick/contracts';
import { Button, ButtonLink, Notice } from '@manspick/design-system/components';
import { SectionHeader, TextField } from '@manspick/design-system/patterns';
import { ApiError, api } from '@manspick/web/client';
import { CustomerShell } from '../shell';
import styles from './customer-signup.module.css';
import { customerPath } from './routes';

// 이 오류가 나면 같은 가입 요청으로는 진행할 수 없어 로그인부터 다시 시작해야 합니다.
const restartCodes = new Set(['SIGNUP_EXPIRED', 'SIGNUP_LOCKED', 'TOO_MANY_CODES']);

const legal = {
  terms: 'https://www.manspick.co.kr/terms.html',
  privacy: 'https://www.manspick.co.kr/privacy.html',
} as const;

export function CustomerSignup() {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [marketing, setMarketing] = useState(false);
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
      const body: CustomerSignupVerifyRequestDTO = {
        code,
        name: name.trim(),
        termsConsent: true,
        privacyConsent: true,
        marketingConsent: marketing,
      };
      await api('/auth/customer/signup/verify', { method: 'POST', body: JSON.stringify(body) });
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
          title="휴대전화 번호를 확인해주세요"
          description="인증번호로 본인 번호를 확인하면 가입이 끝나요. 이 번호로 주문한 예약이 있으면 계정에 함께 연결돼요."
        />
        <form className={styles.form} onSubmit={(event) => void requestCode(event)}>
          <TextField
            label="이름"
            name="name"
            autoComplete="name"
            maxLength={40}
            required
            value={name}
            onValueChange={setName}
            disabled={pending !== '' || restart}
          />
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
            disabled={pending !== '' || restart || !phone.trim() || !name.trim()}
          >
            {sent ? '인증번호 다시 받기' : '인증번호 받기'}
          </Button>
        </form>
        {sent && (
          <form className={styles.form} onSubmit={(event) => void verify(event)}>
            <Notice tone="info">카카오톡으로 인증번호를 보냈어요. 5분 안에 입력해주세요.</Notice>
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
            <section className={styles.consents} aria-label="가입 동의">
              <label>
                <input
                  type="checkbox"
                  required
                  checked={terms}
                  onChange={(event) => setTerms(event.target.checked)}
                />
                <span>
                  <a href={legal.terms} target="_blank" rel="noreferrer">
                    서비스 이용약관
                  </a>{' '}
                  동의
                </span>
                <small className={styles.required}>필수</small>
              </label>
              <label>
                <input
                  type="checkbox"
                  required
                  checked={privacy}
                  onChange={(event) => setPrivacy(event.target.checked)}
                />
                <span>
                  <a href={legal.privacy} target="_blank" rel="noreferrer">
                    개인정보 수집·이용
                  </a>{' '}
                  동의
                </span>
                <small className={styles.required}>필수</small>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={marketing}
                  onChange={(event) => setMarketing(event.target.checked)}
                />
                <span>이벤트·혜택 정보 수신 동의</span>
                <small>선택</small>
              </label>
            </section>
            <Button
              type="submit"
              fullWidth
              loading={pending === 'verify'}
              disabled={pending !== '' || restart || code.length !== 6 || !terms || !privacy}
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
