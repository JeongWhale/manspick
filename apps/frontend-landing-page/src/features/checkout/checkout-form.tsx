// 예약자 동의와 결제창을 관리하고 미연동 시 같은 견적으로 카카오 상담을 안내합니다.
'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type {
  LandingCheckoutRequestDTO,
  LandingCheckoutResultDTO,
  LandingPaymentProvidersDTO,
} from '@manspick/contracts';
import { Button } from '@manspick/design-system/components/button';
import { Notice } from '@manspick/design-system/components/notice';
import { InfoRow } from '@manspick/design-system/patterns/info-row';
import { TextField } from '@manspick/design-system/patterns/text-field';
import type { LandingOrder } from '@manspick/domain';
import { api, ApiError, landingSession } from '@manspick/web/client';
import { money } from '@manspick/web/format';
import { kakaoUrl } from '../site';
import { useHydrated } from '../site/use-hydrated';
import { trackConsult, useLandingJourney } from '../site/use-landing-journey';
import styles from './checkout.module.css';
import { preparingNote, providerNames } from './payment-providers';
import { PaymentResultCard } from './payment-result-card';

type CheckoutState = 'idle' | 'loading' | 'loading-kovan' | 'waiting' | 'received' | 'fallback';

function formatPhone(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  return `${digits.slice(0, 3)}-${digits.slice(3, -4)}-${digits.slice(-4)}`;
}

function openPayment(result: LandingCheckoutResultDTO, popup: Window | null) {
  if ('paymentUrl' in result) {
    if (popup) popup.location.replace(result.paymentUrl);
    else window.location.assign(result.paymentUrl);
    return;
  }
  const action = new URL(result.form.action);
  if (action.protocol !== 'https:' || action.username || action.password)
    throw new Error('결제창 주소를 확인할 수 없습니다.');
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = action.href;
  form.acceptCharset = 'UTF-8';
  form.hidden = true;
  if (popup) {
    window.name = 'mp-checkout';
    popup.name = 'mp-pay-' + crypto.randomUUID();
    form.target = popup.name;
    try {
      popup.resizeTo(830, 700);
    } catch {
      // 브라우저가 크기를 고정한 경우에도 열린 창으로 전송합니다.
    }
  }
  for (const [name, value] of Object.entries(result.form.fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
  if (popup) form.remove();
}

export function CheckoutForm({ order }: { order: LandingOrder }) {
  const ready = useHydrated();
  useLandingJourney(ready ? 'reservation_start' : null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [state, setState] = useState<CheckoutState>('idle');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [providers, setProviders] = useState<LandingPaymentProvidersDTO>();
  const [pendingOrderNo, setPendingOrderNo] = useState('');
  const attempt = useRef<{ popup: Window | null; orderNo?: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void api<LandingPaymentProvidersDTO>('/pay/providers', { signal: controller.signal })
      .then(setProviders)
      .catch(() => {
        // 목록을 조회할 수 없으면 기본 버튼으로 서버가 결제사를 선택합니다.
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const pending = attempt.current;
      if (
        !pending?.orderNo ||
        event.origin !== window.location.origin ||
        event.source !== pending.popup ||
        event.data?.type !== 'mp-pay-result' ||
        event.data.orderNo !== pending.orderNo
      )
        return;
      attempt.current = null;
      if (event.data.result === 'success') setState('received');
      else if (event.data.result === 'pending') {
        setState('idle');
        setPendingOrderNo(pending.orderNo);
      } else {
        setState('idle');
        setError('결제가 완료되지 않았습니다. 다시 시도하거나 카카오톡으로 문의해 주세요.');
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, []);

  useEffect(() => {
    if (state !== 'waiting') return;
    const timer = window.setInterval(() => {
      if (attempt.current?.popup?.closed) {
        attempt.current = null;
        setState('idle');
        setError('결제창이 닫혔습니다. 재시도 전 결제 내역을 확인해 주세요.');
      }
    }, 600);
    return () => window.clearInterval(timer);
  }, [state]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (attempt.current || state === 'received' || pendingOrderNo) return;
    if (!name.trim()) {
      setError('이름을 입력해 주세요.');
      event.currentTarget.querySelector('input')?.focus();
      return;
    }
    setError('');
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const selected = submitter instanceof HTMLButtonElement ? submitter.value : '';
    const provider = selected === 'lucy' || selected === 'kovan' ? selected : undefined;
    if (provider && providers?.ready.length && !providers.ready.includes(provider)) {
      window.open(`/pay-preparing?provider=${provider}`, '_blank', 'width=520,height=760');
      setError(preparingNote(provider));
      return;
    }
    const mobile = window.matchMedia('(max-width: 767px), (pointer: coarse)').matches;
    const popup = mobile ? null : window.open('about:blank', '_blank', 'width=520,height=760');
    attempt.current = { popup };
    setState(provider === 'kovan' ? 'loading-kovan' : 'loading');
    try {
      const attribution = await landingSession().then(
        ({ sessionId, device }) => ({ sessionId, device }),
        () => ({}),
      );
      const request: LandingCheckoutRequestDTO = {
        ...order.selection,
        name: name.trim(),
        tel: phone.replace(/\D/g, ''),
        mobile,
        // 두 필수 동의 체크박스를 통과한 제출만 결제창을 요청합니다.
        termsConsent: true,
        privacyConsent: true,
        provider,
        ...attribution,
      };
      const result = await api<LandingCheckoutResultDTO>('/pay/checkout', {
        method: 'POST',
        body: JSON.stringify(request),
      });
      attempt.current.orderNo = result.orderNo;
      const openPopup = popup && !popup.closed ? popup : null;
      if (openPopup) setState('waiting');
      openPayment(result, openPopup);
    } catch (issue) {
      popup?.close();
      attempt.current = null;
      if (provider && issue instanceof ApiError && issue.code === 'PROVIDER_NOT_READY') {
        setState('idle');
        setError(preparingNote(provider));
      } else if (issue instanceof ApiError && issue.code === 'NOT_CONFIGURED') {
        setState('fallback');
        const summary = [
          '[맨즈픽 예약 문의]',
          `${order.pack.name} 패키지 ${money(order.pack.price)}`,
          ...order.lines.map((line) => `+ ${line.label} ${money(line.price)}`),
          `합계 ${money(order.amount)}`,
        ].join('\n');
        try {
          await navigator.clipboard.writeText(summary);
          setCopied(true);
        } catch {
          setCopied(false);
        }
      } else {
        setState('idle');
        setError(
          issue instanceof ApiError
            ? issue.message
            : '결제창에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.',
        );
      }
    }
  }

  if (pendingOrderNo)
    return <PaymentResultCard result="pending" orderNo={pendingOrderNo} embedded />;
  if (state === 'received')
    return (
      <Notice tone="success">
        결제가 접수되었습니다. 결제 확인 후 입력하신 연락처로 촬영 일정을 안내해 드립니다.
      </Notice>
    );
  const dual = providers?.buttons.includes('lucy') && providers.buttons.includes('kovan');
  return (
    <form className={styles.form} method="post" onSubmit={submit} inert={!ready} aria-busy={!ready}>
      <section className={styles.card}>
        <h2>예약자 정보</h2>
        <div className={styles.fields}>
          <TextField
            label="이름"
            name="name"
            value={name}
            onValueChange={setName}
            autoComplete="name"
            placeholder="홍길동"
            required
            maxLength={30}
          />
          <TextField
            label="연락처"
            name="tel"
            value={phone}
            onValueChange={(value) => setPhone(formatPhone(value))}
            type="tel"
            autoComplete="tel"
            inputMode="numeric"
            pattern="[0-9]{3}-[0-9]{3,4}-[0-9]{4}"
            placeholder="010-0000-0000"
            required
          />
        </div>
        <p>결제 후 입력하신 연락처로 촬영 일정을 조율해 드립니다.</p>
      </section>
      <section className={styles.card}>
        <h2>결제 수단</h2>
        <p>결제하기를 누르면 열리는 결제창에서 결제 수단을 선택합니다.</p>
      </section>
      <section className={styles.card}>
        <h2>취소·환불 안내</h2>
        <InfoRow label="촬영일 3일 전까지" value="전액 환불" />
        <InfoRow label="촬영일 2일 전 ~ 전날" value="50% 차감 후 환불" />
        <InfoRow label="촬영 당일 취소·노쇼" value="환불 불가" />
        <label className={styles.consent}>
          <input type="checkbox" required />
          <span>
            <a href="/terms" target="_blank" rel="noopener">
              이용약관
            </a>{' '}
            및 취소·환불 규정에 동의합니다.
          </span>
        </label>
        <label className={styles.consent}>
          <input type="checkbox" required />
          <span>
            <a href="/privacy" target="_blank" rel="noopener">
              개인정보 수집·이용
            </a>
            에 동의합니다.
          </span>
        </label>
      </section>
      {error && <Notice tone="error">{error}</Notice>}
      {state !== 'fallback' && (
        <div className={styles.payButtons}>
          <Button
            fullWidth
            type="submit"
            value={dual ? 'lucy' : ''}
            loading={state === 'loading'}
            disabled={state === 'waiting' || state === 'loading-kovan'}
          >
            {dual && `${providerNames.lucy}로 `}
            {money(order.amount)} 결제하기
          </Button>
          {dual && (
            <Button
              fullWidth
              type="submit"
              value="kovan"
              variant="secondary"
              loading={state === 'loading-kovan'}
              disabled={state === 'waiting' || state === 'loading'}
            >
              {providerNames.kovan}으로 {money(order.amount)} 결제하기
            </Button>
          )}
        </div>
      )}
      {state === 'waiting' && <Notice>새로 열린 결제창에서 결제를 진행해 주세요.</Notice>}
      {state === 'fallback' && (
        <section className={styles.card} role="status">
          <h2>온라인 결제를 준비하고 있습니다</h2>
          <p>
            결제된 금액은 없습니다.{' '}
            {copied
              ? '복사한 구성을 채팅창에 붙여넣어 주세요.'
              : '채팅창에 선택하신 패키지와 옵션을 알려 주세요.'}
          </p>
          <a
            className={styles.kakao}
            href={kakaoUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => void trackConsult('checkout-kakao')}
          >
            카카오톡으로 예약하기
          </a>
        </section>
      )}
    </form>
  );
}
