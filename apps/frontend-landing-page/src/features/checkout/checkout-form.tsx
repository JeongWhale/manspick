// Figma ⑦·⑦-g 결제하기: 진행 단계, 회원 정보 자동 채움(본인 확인 번호 고정) 또는 비회원 입력, 예약 정보·환불 안내, 필수 동의와 결제창을 관리합니다.
// 결제사가 연결되지 않았으면 같은 견적으로 카카오 상담을 안내합니다.
'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import type {
  LandingCheckoutRequestDTO,
  LandingCheckoutResultDTO,
  LandingPaymentProvidersDTO,
} from '@manspick/contracts';
import { Button } from '@manspick/design-system/components/button';
import { Notice } from '@manspick/design-system/components/notice';
import { FlowStepper } from '@manspick/design-system/patterns/flow-stepper';
import { InfoRow } from '@manspick/design-system/patterns/info-row';
import { TextField } from '@manspick/design-system/patterns/text-field';
import type { LandingOrder } from '@manspick/domain';
import { api, ApiError, landingSession } from '@manspick/web/client';
import { money } from '@manspick/web/format';
import { marketingIncludes } from '../package-quiz/marketing-offers';
import { kakaoUrl } from '../site';
import { customerLoginUrl } from '../site/customer-app';
import { useHydrated } from '../site/use-hydrated';
import { trackConsult, useLandingJourney } from '../site/use-landing-journey';
import { useLandingViewer } from '../site/use-landing-viewer';
import { CheckoutDisclosure } from './checkout-disclosure';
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

// ⑤ 비회원 결제 카드가 주소의 # 뒤에 실어 보낸 이름·번호를 처음 한 번만 읽고 주소에서 지웁니다.
type GuestEntry = { name: string; tel: string };
const noGuestEntry: GuestEntry = { name: '', tel: '' };
let guestEntryCache: GuestEntry | undefined;
const subscribeGuestEntry = () => () => {};

function readGuestEntry() {
  if (guestEntryCache) return guestEntryCache;
  const values = new URLSearchParams(window.location.hash.slice(1));
  const name = values.get('name')?.trim().slice(0, 30) ?? '';
  const tel = values.get('tel')?.replace(/\D/g, '') ?? '';
  if (values.has('name') || values.has('tel'))
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  guestEntryCache = { name, tel: /^01\d{8,9}$/.test(tel) ? tel : '' };
  return guestEntryCache;
}

function serverGuestEntry() {
  return noGuestEntry;
}

// 로그인한 뒤 같은 구성으로 돌아올 결제 주소입니다.
function checkoutHref(order: LandingOrder) {
  const query = new URLSearchParams({ pkg: order.pkg });
  for (const key of ['clothes-rental', 'clothes-brand'] as const)
    if (order.selection[key]) query.set(key, String(order.selection[key]));
  if (order.selection.addons.length) query.set('addons', order.selection.addons.join(','));
  return `/checkout?${query}`;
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

export function CheckoutForm({ order, guest }: { order: LandingOrder; guest: boolean }) {
  const ready = useHydrated();
  useLandingJourney(ready ? 'reservation_start' : null);
  const { viewer, ready: viewerReady } = useLandingViewer();
  const member = viewer.member;
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  // 화면이 연결되면 주소로 받은 비회원 진입값을 입력칸에 한 번 채웁니다(렌더 중 상태 맞춤).
  const entry = useSyncExternalStore(subscribeGuestEntry, readGuestEntry, serverGuestEntry);
  const [appliedEntry, setAppliedEntry] = useState(noGuestEntry);
  if (entry !== appliedEntry) {
    setAppliedEntry(entry);
    if (entry.name) setName(entry.name);
    if (entry.tel) setPhone(formatPhone(entry.tel));
  }
  const [state, setState] = useState<CheckoutState>('idle');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [providers, setProviders] = useState<LandingPaymentProvidersDTO>();
  const [pendingOrderNo, setPendingOrderNo] = useState('');
  const [receivedOrderNo, setReceivedOrderNo] = useState('');
  const attempt = useRef<{ popup: Window | null; orderNo?: string } | null>(null);
  // 로그인 확인이 끝나기 전에는 주소(guest=1)로 판단하고, 확인 뒤 회원이 아니면 비회원 결제로 봅니다.
  const asGuest = !member && (guest || viewerReady);
  // 화면 연결과 회원 확인이 끝나기 전에는 입력을 막아, 입력값이 회원·비회원 화면 전환에 사라지지 않게 합니다.
  const formReady = ready && (guest || viewerReady);
  const checkoutPath = checkoutHref(order);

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
      if (event.data.result === 'success') {
        setReceivedOrderNo(pending.orderNo);
        setState('received');
      } else if (event.data.result === 'pending') {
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
    if (!member && !name.trim()) {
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
        // 회원이면 서버가 로그인한 계정의 이름·번호로 다시 채웁니다.
        name: member ? member.name : name.trim(),
        tel: member ? member.phone : phone.replace(/\D/g, ''),
        mobile,
        // 필수 동의 체크박스를 통과한 제출만 결제창을 요청합니다.
        termsConsent: true,
        privacyConsent: true,
        ...(!member && { serviceNotificationConsent: true }),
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

  const dual = providers?.buttons.includes('lucy') && providers.buttons.includes('kovan');
  const summaryLine = `${order.pack.name} 패키지${order.lines.map((line) => ` + ${line.label}`).join('')} · 일정은 결제 후 선택`;
  const steps = ['패키지', asGuest ? '정보 입력' : '로그인', '결제'] as const;
  const received = pendingOrderNo ? (
    <PaymentResultCard result="pending" orderNo={pendingOrderNo} embedded />
  ) : state === 'received' ? (
    <PaymentResultCard result="success" orderNo={receivedOrderNo} embedded />
  ) : null;
  return (
    <>
      <FlowStepper className={styles.stepper} steps={steps} current={3} />
      <main className={styles.main} id="main-content">
        <div className={styles.head}>
          <h1>결제하기</h1>
          <p>예약 정보를 확인하고 결제해 주세요.</p>
        </div>
        <noscript>
          <a href={kakaoUrl} className={styles.kakao}>
            카카오톡으로 예약하기
          </a>
        </noscript>
        {received ?? (
          <form
            className={styles.form}
            method="post"
            onSubmit={submit}
            inert={!formReady}
            aria-busy={!formReady}
          >
            <div className={styles.column}>
              <section className={`${styles.card} ${styles.buyer}`} aria-labelledby="buyer-title">
                <h2 id="buyer-title" className={styles.cardTitle}>
                  예약자 정보{asGuest && ' (비회원)'}
                </h2>
                {member ? (
                  <>
                    <TextField
                      label="이름"
                      name="name"
                      value={member.name}
                      onValueChange={() => {}}
                      readOnly
                      className={styles.readOnly}
                    />
                    <TextField
                      label="연락처"
                      name="tel"
                      value={formatPhone(member.phone)}
                      onValueChange={() => {}}
                      readOnly
                      className={styles.readOnly}
                      trailing={<span className={styles.verified}>본인 확인됨</span>}
                    />
                    <p className={styles.caption}>
                      가입할 때 확인한 번호라 바꿀 수 없어요. 결제 후 이 번호로 촬영 일정을 조율해
                      드립니다.
                    </p>
                  </>
                ) : (
                  <>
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
                    <p className={styles.caption}>
                      입력한 번호로 예약 접수 알림톡과 촬영 준비 링크를 보내 드려요. 번호를 한 번 더
                      확인해 주세요.
                    </p>
                    <p className={styles.caption}>
                      회원으로 결제하면 촬영 진행 순서를 계속 볼 수 있어요{' '}
                      <a className={styles.inlineLink} href={customerLoginUrl(checkoutPath)}>
                        로그인
                      </a>
                    </p>
                  </>
                )}
              </section>
              <section className={`${styles.card} ${styles.method}`} aria-labelledby="method-title">
                <h2 id="method-title" className={styles.cardTitle}>
                  결제 수단
                </h2>
                <p className={styles.body}>
                  결제하기를 누르면 열리는 결제창에서 카드·간편결제 등 결제 수단을 선택합니다.
                </p>
              </section>
              <CheckoutDisclosure
                className={styles.refund}
                title="취소·환불 안내"
                summary="3일 전까지 전액 환불 · 당일 취소·노쇼는 환불 불가"
              >
                <InfoRow label="촬영일 3일 전까지" value="전액 환불" />
                <InfoRow label="촬영일 2일 전 ~ 전날" value="50% 차감 후 환불" />
                <InfoRow label="촬영 당일 취소·노쇼" value="환불 불가" />
                <InfoRow label="촬영 시작 30분 이상 지각" value="노쇼와 같이 처리" />
              </CheckoutDisclosure>
            </div>
            <div className={styles.column}>
              <CheckoutDisclosure
                className={styles.order}
                title="예약 정보"
                summary={summaryLine}
                footer={
                  <div className={styles.total}>
                    <span>카드 결제 금액</span>
                    <strong>{money(order.amount)}</strong>
                  </div>
                }
              >
                <InfoRow label={`${order.pack.name} 패키지`} value={money(order.pack.price)} />
                <ul className={styles.includes}>
                  {marketingIncludes[order.pkg].map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                {order.lines.length > 0 && <h3 className={styles.subTitle}>추가 옵션</h3>}
                {order.lines.map((line) => (
                  <InfoRow key={line.id} label={line.label} value={`+${money(line.price)}`} />
                ))}
                <h3 className={styles.subTitle}>촬영 일정</h3>
                <InfoRow label="사전 설문 첫 단계에서 골라요" value="결제 후" />
              </CheckoutDisclosure>
              <section
                className={`${styles.card} ${styles.consents}`}
                aria-labelledby="consent-title"
              >
                <h2 id="consent-title" className={styles.cardTitle}>
                  필수 동의
                </h2>
                <label className={styles.consent}>
                  <input type="checkbox" required />
                  <span>
                    [필수]{' '}
                    <a href="/terms" target="_blank" rel="noopener">
                      이용약관·취소·환불 규정
                    </a>{' '}
                    동의
                  </span>
                </label>
                <label className={styles.consent}>
                  <input type="checkbox" required />
                  <span>
                    [필수]{' '}
                    <a href="/privacy" target="_blank" rel="noopener">
                      개인정보 수집·이용
                    </a>{' '}
                    동의
                  </span>
                </label>
                {asGuest && (
                  <label className={styles.consent}>
                    <input type="checkbox" name="serviceNotificationConsent" required />
                    <span>[필수] 예약 접수·촬영 준비 알림톡(문자) 수신 동의</span>
                  </label>
                )}
              </section>
              <div className={styles.payArea}>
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
                <p className={styles.payNote}>
                  {asGuest
                    ? '결제 후 알림톡 링크에서 사전 설문과 희망 일정을 이어서 작성해요.'
                    : '결제 후 사전 설문에서 희망 일정을 고르면 디렉터가 확정해요.'}
                </p>
                {state === 'waiting' && <Notice>새로 열린 결제창에서 결제를 진행해 주세요.</Notice>}
                {state === 'fallback' && (
                  <section className={styles.card} role="status">
                    <h2 className={styles.cardTitle}>온라인 결제를 준비하고 있습니다</h2>
                    <p className={styles.body}>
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
              </div>
            </div>
          </form>
        )}
      </main>
    </>
  );
}
