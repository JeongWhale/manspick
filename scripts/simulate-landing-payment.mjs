// 로컬 API에 랜딩 결제창을 발급하고 서명된 코밴 승인 통보를 보내 결제 후 예약 접수를 시연합니다.
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: options } = parseArgs({
  options: {
    name: { type: 'string', default: '테스트 구매자' },
    phone: { type: 'string', default: '0109' + String(Date.now()).slice(-7) },
    pkg: { type: 'string', default: 'hybrid' },
    api: { type: 'string', default: 'http://127.0.0.1:8787' },
  },
});

function localVars() {
  const file = new URL('../infra/.dev.vars', import.meta.url);
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return {};
  }
  return Object.fromEntries(
    text
      .split('\n')
      .map((line) => line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/))
      .filter(Boolean)
      .map((match) => [match[1], match[2].trim()]),
  );
}

async function call(path, init) {
  const response = await fetch(new URL('/api' + path, options.api), init);
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

const api = new URL(options.api);
if (!['127.0.0.1', 'localhost'].includes(api.hostname))
  throw new Error('로컬 API에서만 결제 승인을 시연할 수 있습니다.');
const { KOVAN_API_KEY: key, KOVAN_MID: mid } = localVars();
if (!key || !mid)
  throw new Error(
    'infra/.dev.vars에 로컬 전용 KOVAN_MID, KOVAN_API_KEY, KOVAN_PAY_URL을 넣고 API를 다시 실행해주세요.',
  );

const checkout = await call('/pay/checkout', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Manspick-Surface': 'landing',
    Origin: api.origin,
  },
  body: JSON.stringify({
    pkg: options.pkg,
    'clothes-rental': 1,
    'clothes-brand': 0,
    addons: ['hair'],
    name: options.name,
    tel: options.phone,
    mobile: false,
    provider: 'kovan',
    termsConsent: true,
    privacyConsent: true,
  }),
});
if (checkout.status !== 200) {
  console.error('결제창 발급 실패', checkout.status, JSON.stringify(checkout.body));
  process.exit(1);
}
const { orderNo, amount, form } = checkout.body.data;
console.log(`1. 결제창 발급: ${orderNo} · ${amount.toLocaleString('ko-KR')}원`);

const tid = 'LOCAL' + Date.now();
const approval = await call('/pay/kovan-notify', {
  method: 'POST',
  headers: { 'X-Manspick-Surface': 'landing' },
  body: new URLSearchParams({
    RESULT_CODE: 'EC0000',
    TID: tid,
    ORDERNO: orderNo,
    MID: mid,
    RESERVED01: form.fields.reserved01,
    APPROAMT: form.fields.buyReqamt,
    CHECK_HASH: createHmac('sha256', key)
      .update('EC0000' + tid + orderNo)
      .digest('base64'),
  }),
});
if (approval.status !== 200) {
  console.error('승인 통보 실패', approval.status, JSON.stringify(approval.body));
  process.exit(1);
}
console.log(`2. 승인 통보 처리: ${options.name} · ${options.phone}`);
console.log(
  '3. 어드민 http://localhost:3002 에 director1 / director1 로 로그인해 고객 검색에서 확인하세요.',
);
