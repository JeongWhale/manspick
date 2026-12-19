// 랜딩 주문번호를 한국 날짜별 일련번호(MP-YYYYMMDD-NNN)로 발급하고 통보 주문번호 형식을 확인합니다.
import { DomainError, koreaDate } from '@manspick/domain';
import { first } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';

// 새 형식과, 형식을 바꾸기 전에 발급됐을 수 있는 루시·코밴 주문번호를 함께 받습니다.
const current = /^MP-\d{8}-\d{3,6}$/;
const lucyLegacy = /^MP\d{8}-[A-Z0-9]{8,32}$/;
const kovanLegacy = /^MP\d{8}[A-Z0-9]{1,10}$/;

export function isLandingOrderNo(value: string, provider: 'lucy' | 'kovan') {
  return current.test(value) || (provider === 'lucy' ? lucyLegacy : kovanLegacy).test(value);
}

// 한 문장으로 그날의 번호를 1 올려 받으므로 동시에 결제창을 열어도 번호가 겹치지 않습니다.
export async function allocateLandingOrderNo(env: Env, now = new Date()) {
  const date = koreaDate(now).replaceAll('-', '');
  const row = await first<{ last_no: number }>(
    env,
    `INSERT INTO landing_order_sequences(order_date,last_no) VALUES(?,1)
     ON CONFLICT(order_date) DO UPDATE SET last_no=last_no+1 RETURNING last_no`,
    date,
  );
  if (!row || !Number.isSafeInteger(row.last_no) || row.last_no > 999_999)
    throw new DomainError('ORDER_NO_UNAVAILABLE', '주문번호를 발급하지 못했습니다.', 503);
  return `MP-${date}-${String(row.last_no).padStart(3, '0')}`;
}
