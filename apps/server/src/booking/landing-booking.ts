// 랜딩 결제창을 발급할 때 구매자를 보관하고, 검증된 최초 승인으로 고객·주문·예약·결제를 한 번만 만듭니다.
import {
  DomainError,
  landingAddons,
  resolveCatalogPackage,
  type LandingOrder,
} from '@manspick/domain';
import { batch, first, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { id } from '../security/crypto.ts';
import { approveLandingCheckout } from './landing-attribution.ts';
import { catalog } from './catalog.ts';

export type LandingProvider = 'lucy' | 'kovan';

type LandingOrderRow = {
  order_no: string;
  buyer_name: string;
  buyer_phone: string;
  customer_id: string | null;
  service_notification_consent: number;
  transaction_id: string | null;
  approved_at: string | null;
  shoot_id: string | null;
  cancelled_at: string | null;
};

export async function recordLandingOrder(
  env: Env,
  provider: LandingProvider,
  orderNo: string,
  order: LandingOrder,
  buyer: {
    name: string;
    phone: string;
    customerId?: string | null;
    serviceNotificationConsent?: boolean;
  },
) {
  // 구매자를 저장하지 못하면 승인 후 예약을 만들 수 없으므로 결제창을 넘기지 않습니다.
  await statement(
    env,
    `INSERT INTO landing_orders(order_no,provider,order_code,amount,buyer_name,buyer_phone,terms_consent,privacy_consent,customer_id,service_notification_consent)
     VALUES(?,?,?,?,?,?,1,1,?,?)`,
    orderNo,
    provider,
    order.code,
    order.amount,
    buyer.name,
    buyer.phone,
    buyer.customerId ?? null,
    buyer.serviceNotificationConsent ? 1 : 0,
  ).run();
}

async function issuedOrder(
  env: Env,
  provider: LandingProvider,
  orderNo: string,
  order: LandingOrder,
) {
  return first<LandingOrderRow>(
    env,
    `SELECT order_no,buyer_name,buyer_phone,customer_id,service_notification_consent,transaction_id,approved_at,shoot_id,cancelled_at FROM landing_orders
     WHERE order_no=? AND provider=? AND order_code=? AND amount=?`,
    orderNo,
    provider,
    order.code,
    order.amount,
  );
}

function addonQuantity(order: LandingOrder, key: string) {
  if (key === 'clothes-rental' || key === 'clothes-brand') return order.selection[key];
  return order.selection.addons.includes(key) ? 1 : 0;
}

async function createBooking(
  env: Env,
  provider: LandingProvider,
  row: LandingOrderRow,
  order: LandingOrder,
  tid: string,
) {
  const now = new Date().toISOString();
  const available = await catalog(env, { includeInactive: true });
  const stored = resolveCatalogPackage(available.packages, order.pack.id);
  // 실제 결제한 랜딩 가격을 주문 스냅샷에 남깁니다.
  const snapshot = {
    ...(stored ?? {
      id: order.pack.id,
      name: order.pack.name,
      duration: order.pack.duration,
      outfits: order.pack.outfits,
    }),
    price: order.pack.price,
    additionalDifficultyWeight: 0,
  };
  const included = available.packageItems.filter(
    (item) => item.packageId === snapshot.id && item.inclusionType === 'included',
  );
  const addons = landingAddons
    .map((addon) => ({ addon, quantity: addonQuantity(order, addon.key) }))
    .filter(({ quantity }) => quantity > 0);
  const shootId = id();
  const guard = id();
  const profile = {
    bookingName: row.buyer_name,
    paymentAmount: order.amount,
    kakaoNickname: '',
    marketingConsent: false,
    privacyConsent: true,
    termsConsent: true,
    serviceNotificationConsent: row.service_notification_consent === 1,
    landingOrder: { orderNo: row.order_no, lines: order.lines },
  };
  await batch(env, [
    statement(
      env,
      `INSERT INTO mutation_guards(id,ok) SELECT ?,CASE WHEN EXISTS(
        SELECT 1 FROM landing_orders WHERE order_no=? AND shoot_id IS NULL) THEN 1 ELSE 0 END`,
      guard,
      row.order_no,
    ),
    statement(
      env,
      'INSERT INTO customers(id,name,phone) VALUES(?,?,?) ON CONFLICT(phone) DO NOTHING',
      id(),
      row.buyer_name,
      row.buyer_phone,
    ),
    statement(
      env,
      `INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount)
       VALUES(?,COALESCE(?,(SELECT id FROM customers WHERE phone=?)),?,'survey_pending',?,?,?)`,
      shootId,
      row.customer_id,
      row.buyer_phone,
      // 기존 NOT NULL UNIQUE 열에 SHA-256 해시와 일치할 수 없는 미발급 값을 둡니다.
      'unissued:' + shootId,
      snapshot.id,
      JSON.stringify(snapshot),
      order.amount,
    ),
    // 판매 목록에 없는 랜딩 옵션은 예약 메모의 주문 구성에만 남깁니다.
    ...addons.map(({ addon, quantity }) =>
      statement(
        env,
        'INSERT INTO shoot_addons(shoot_id,addon_id,name,quantity,unit_price) SELECT ?,id,?,?,? FROM items WHERE id=?',
        shootId,
        addon.label,
        quantity,
        addon.price,
        addon.id,
      ),
    ),
    ...included.map((item) =>
      statement(
        env,
        `INSERT INTO order_items(order_id,item_id,inclusion_type,item_name,quantity,unit_price_krw) SELECT ?,id,'included',name,?,0 FROM items WHERE id=?`,
        shootId,
        item.quantity,
        item.itemId,
      ),
    ),
    // 로그인한 회원이 결제했거나 결제한 번호가 이미 휴대전화 인증을 마친 회원이면 회원 주문으로, 아니면 비회원 주문으로 둡니다.
    statement(
      env,
      `UPDATE orders SET sales_channel='pg',customer_id=COALESCE(?,(SELECT c.id FROM customers c WHERE c.phone=?
        AND (EXISTS(SELECT 1 FROM customer_social_accounts a WHERE a.customer_id=c.id)
          OR EXISTS(SELECT 1 FROM customer_credentials k WHERE k.customer_id=c.id)))) WHERE id=?`,
      row.customer_id,
      row.buyer_phone,
      shootId,
    ),
    statement(
      env,
      `INSERT INTO payments(id,shoot_id,kind,channel,amount,state,provider,provider_transaction_id,confirmed_at)
       VALUES(?,?,'base','pg',?,'confirmed',?,?,?)`,
      id(),
      shootId,
      order.amount,
      provider,
      tid,
      now,
    ),
    statement(env, 'INSERT INTO surveys(shoot_id) VALUES(?)', shootId),
    statement(
      env,
      'INSERT INTO shoot_workspace(shoot_id,profile_json) VALUES(?,?)',
      shootId,
      JSON.stringify(profile),
    ),
    statement(
      env,
      "INSERT INTO timeline(id,shoot_id,to_status,actor_id,actor_name,reason) VALUES(?,?,'survey_pending','customer','고객',?)",
      id(),
      shootId,
      '랜딩 결제 승인 및 예약 접수 완료',
    ),
    statement(
      env,
      "INSERT INTO notifications(id,shoot_id,kind,body,send_at) VALUES(?,?,'booking',?,?)",
      id(),
      shootId,
      '랜딩 결제 · 일정 선택 대기',
      now,
    ),
    statement(
      env,
      `UPDATE landing_orders SET shoot_id=?,customer_id=(SELECT customer_id FROM shoots WHERE id=?),transaction_id=?,approved_at=COALESCE(approved_at,?),booking_error=NULL
       WHERE order_no=? AND shoot_id IS NULL`,
      shootId,
      shootId,
      tid,
      now,
      row.order_no,
    ),
    statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard),
  ]);
  return shootId;
}

// 승인 통보는 재전송될 수 있으므로 같은 주문은 한 번만 예약으로 만들고 이후에는 기존 예약을 돌려줍니다.
export async function approveLandingOrder(
  env: Env,
  provider: LandingProvider,
  orderNo: string,
  tid: string,
  order: LandingOrder,
) {
  await approveLandingCheckout(env, orderNo, tid, order);
  const row = await issuedOrder(env, provider, orderNo, order);
  if (!row) return null;
  if (row.shoot_id) return row.shoot_id;
  // 승인 통보보다 전액 취소 통보가 먼저 반영된 주문은 예약으로 만들지 않습니다.
  if (row.cancelled_at) return null;
  if (row.transaction_id && row.transaction_id !== tid) return null;
  // 다른 주문에 이미 연결된 거래 번호는 다시 사용하지 않습니다.
  if (
    await first(
      env,
      'SELECT 1 FROM landing_orders WHERE transaction_id=? AND order_no!=?',
      tid,
      orderNo,
    )
  )
    return null;
  try {
    return await createBooking(env, provider, row, order, tid);
  } catch (error) {
    if (!(error instanceof DomainError && error.status === 409)) throw error;
    const current = await issuedOrder(env, provider, orderNo, order);
    if (current?.shoot_id) return current.shoot_id;
    // 같은 연락처에 진행 중인 예약이 있으면 결제는 승인 상태로 남기고 운영자가 확인하도록 표시합니다.
    await statement(
      env,
      `UPDATE OR IGNORE landing_orders SET transaction_id=?,approved_at=COALESCE(approved_at,CURRENT_TIMESTAMP),booking_error='ACTIVE_BOOKING'
       WHERE order_no=? AND shoot_id IS NULL`,
      tid,
      orderNo,
    ).run();
    console.warn(JSON.stringify({ event: 'landing_booking_conflict', orderNo }));
    return null;
  }
}
