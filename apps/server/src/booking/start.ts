// 신규 예약의 입력을 확인하고 고객, 디렉터, 시간, 결제를 함께 접수합니다.
import {
  DomainError,
  resolveCatalogPackage,
  validateCatalogQuantities,
  additionalDifficultyWeight,
} from '@manspick/domain';
import type { Actor, AddonDTO, BookingResultDTO } from '@manspick/contracts';
import { batch, first, statement } from '../database/statements.ts';
import { requiredText } from '../http/input.ts';
import { isCustomerTestRequest, localDemo, testCheckoutEnabled } from '../runtime/env.ts';
import type { Env } from '../runtime/env.ts';
import { hash, id } from '../security/crypto.ts';
import { normalizePhone } from '../security/phone.ts';
import { catalog } from './catalog.ts';
import { directors } from './directors.ts';
import {
  availableSlots,
  directorAvailability,
  requestedTimes,
  scheduleOption,
} from './schedule-options.ts';
import { operationsPolicy } from '../settings/operations-policy.ts';
import { validVisit } from '../analytics/analytics.ts';
import {
  BOOKING_RECEIVED_NOTICE,
  EXTERNAL_PAYMENT_CHANNELS,
} from '../shoots/payment-confirmation.ts';

// 이전에 잠금이 해제된 예약은 새 예약으로 대체할 수 있습니다.
const rebookableShoot = `(s.status='calendar_pending' AND s.starts_at IS NULL
  AND s.ends_at IS NULL AND s.director_id IS NULL
  AND EXISTS(SELECT 1 FROM payments p WHERE p.shoot_id=s.id AND p.kind='base' AND p.state='released')
  AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.shoot_id=s.id AND p.kind='base' AND p.state!='released'))`;

const REBOOK_REASON = '예약 대기 만료 후 새 예약 접수';
const DUPLICATE_REASON = '같은 연락처로 새 예약 접수 시도 · 진행 중인 예약이 있어 저장하지 않음';

async function activeBooking(env: Env, phone: string) {
  return first<{ id: string; version: number; rebookable: number }>(
    env,
    `SELECT s.id,s.version,${rebookableShoot} AS rebookable FROM shoots s
     JOIN customers c ON c.id=s.customer_id WHERE c.phone=? AND s.status NOT IN
     ('cancelled','shoot_complete','delivered','review_requested','review_pending','review_confirmed','originals_pending','originals_delivered','follow_up')`,
    phone,
  );
}

// 응답은 일반 접수와 같게 두고, 버려진 재접수를 직원이 볼 수 있도록 진행 중인 예약에 한 시간에 한 번 남깁니다.
async function recordDuplicate(env: Env, shootId: string, channel: string) {
  const reason = `${DUPLICATE_REASON} · 결제 경로 ${channel}`;
  await statement(
    env,
    `INSERT INTO timeline(id,shoot_id,actor_id,actor_name,reason)
     SELECT ?,?,'system','시스템',? WHERE NOT EXISTS(
       SELECT 1 FROM timeline WHERE shoot_id=? AND reason=? AND created_at>datetime('now','-1 hour'))`,
    id(),
    shootId,
    reason,
    shootId,
    reason,
  ).run();
}

export async function start(
  request: Request,
  env: Env,
  body: Record<string, unknown>,
  registeredBy?: Actor,
): Promise<BookingResultDTO> {
  const name = requiredText(body, 'name', 40);
  const phone = normalizePhone(requiredText(body, 'phone', 20));
  let packageId = requiredText(body, 'packageId', 80);
  const now = new Date();
  const policy = await operationsPolicy(env);
  const times = requestedTimes(body, now, policy);
  const channel = typeof body.paymentChannel === 'string' ? body.paymentChannel : 'pg';
  const external = EXTERNAL_PAYMENT_CHANNELS.includes(channel);
  // 공개 경로의 플랫폼 결제는 주문을 확인할 수 없으므로 직원이 확인할 때까지 대기합니다.
  const awaitingConfirmation = external && !registeredBy;
  const testPg = channel === 'pg';
  if (!external && !testPg && !(registeredBy && channel === 'bank'))
    throw new DomainError('INVALID_CHANNEL', '결제 경로를 확인해주세요.');
  const platformNickname = external ? requiredText(body, 'platformNickname', 80) : null;
  if (testPg && !testCheckoutEnabled(request, env))
    throw new DomainError(
      'PAYMENT_PROVIDER_UNAVAILABLE',
      '직접결제 서비스가 아직 연결되지 않았습니다.',
      503,
    );
  if (
    testPg &&
    (body.testCheckoutApproved !== true || !Number.isSafeInteger(body.testCheckoutAmountKrw))
  )
    throw new DomainError('CHECKOUT_REQUIRED', '주문 금액을 확인하고 테스트 결제를 완료해주세요.');
  if (body.privacyConsent !== true || body.serviceNotificationConsent !== true)
    throw new DomainError(
      'CONSENT_REQUIRED',
      '개인정보 처리와 서비스 안내 필수 동의를 확인해주세요.',
    );
  if (body.marketingConsent !== undefined && typeof body.marketingConsent !== 'boolean')
    throw new DomainError('INVALID_INPUT', '마케팅 동의 여부를 확인해주세요.');
  const ip = await hash(request.headers.get('CF-Connecting-IP') ?? 'local');
  await statement(
    env,
    'INSERT INTO rate_limits(key,count,resets_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN resets_at<? THEN 1 ELSE count+1 END,resets_at=CASE WHEN resets_at<? THEN excluded.resets_at ELSE resets_at END',
    `start:${ip}`,
    new Date(now.getTime() + 600000).toISOString(),
    now.toISOString(),
    now.toISOString(),
  ).run();
  const rate = await first<{ count: number }>(
    env,
    'SELECT count FROM rate_limits WHERE key=?',
    `start:${ip}`,
  );
  if (rate && rate.count > 20)
    throw new DomainError('RATE_LIMITED', '잠시 후 다시 시도해주세요.', 429);
  const demo = localDemo(request, env);
  const customerTest = isCustomerTestRequest(request, env);
  const accepted = {
    accepted: true as const,
    message: '예약 접수 요청이 처리되었어요.',
  };
  const existing = await activeBooking(env, phone);
  const duplicate = existing && !existing.rebookable;
  if (demo && duplicate) {
    await recordDuplicate(env, existing.id, channel);
    return accepted;
  }
  const replacement = existing?.rebookable ? existing : null;
  const available = await catalog(env);
  const pack = resolveCatalogPackage(available.packages, packageId);
  if (!pack) throw new DomainError('INVALID_PACKAGE', '패키지를 확인해주세요.');
  packageId = pack.id;
  const requested = body.addons ?? [];
  if (!Array.isArray(requested) || requested.length > available.addons.length)
    throw new DomainError('INVALID_ADDONS', '옵션을 확인해주세요.');
  const composition = available.packageItems.filter((item) => item.packageId === pack.id);
  const included = composition.filter((item) => item.inclusionType === 'included');
  const selected: { addon: AddonDTO; quantity: number }[] = [];
  for (const entry of requested) {
    if (!entry || typeof entry !== 'object')
      throw new DomainError('INVALID_ADDONS', '옵션을 확인해주세요.');
    const value = entry as { id?: unknown; quantity?: unknown };
    const addon = available.addons.find((item) => item.id === value.id);
    const quantity = value.quantity;
    const option = composition.find(
      (row) => row.itemId === value.id && row.inclusionType === 'optional',
    );
    if (
      !addon ||
      !option ||
      typeof quantity !== 'number' ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > option.quantity ||
      selected.some((item) => item.addon.id === addon.id)
    )
      throw new DomainError('INVALID_ADDONS', '옵션 수량을 확인해주세요.');
    selected.push({ addon, quantity });
  }
  validateCatalogQuantities(pack, selected);
  const addonIds = [
    ...new Set([...selected.map((item) => item.addon.id), ...included.map((item) => item.itemId)]),
  ];
  const options = times.map(({ date, time }) =>
    scheduleOption(date, time, packageId, pack.duration, addonIds.includes('shopping'), policy),
  );
  const eligible = await directors(env, packageId, addonIds);
  const shootId = id();
  const amount =
    pack.price + selected.reduce((sum, item) => sum + item.addon.price * item.quantity, 0);
  if (testPg && body.testCheckoutAmountKrw !== amount)
    throw new DomainError(
      'CHECKOUT_AMOUNT_CHANGED',
      '주문 금액이 변경됐습니다. 금액을 다시 확인해주세요.',
      409,
    );
  const reportedAmount = body.paymentAmount;
  if (
    reportedAmount !== undefined &&
    reportedAmount !== null &&
    (typeof reportedAmount !== 'number' ||
      !Number.isSafeInteger(reportedAmount) ||
      reportedAmount < 0 ||
      reportedAmount > 100000000)
  )
    throw new DomainError('INVALID_INPUT', '신고 결제 금액을 확인해주세요.');
  if (
    body.kakaoNickname !== undefined &&
    (typeof body.kakaoNickname !== 'string' || body.kakaoNickname.length > 80)
  )
    throw new DomainError('INVALID_INPUT', '카카오 닉네임을 확인해주세요.');
  const profile = {
    bookingName: name,
    paymentAmount: reportedAmount ?? null,
    kakaoNickname: typeof body.kakaoNickname === 'string' ? body.kakaoNickname.trim() : '',
    marketingConsent: body.marketingConsent === true,
    privacyConsent: body.privacyConsent === true,
    serviceNotificationConsent: body.serviceNotificationConsent === true,
  };
  for (const director of eligible) {
    const possible = await availableSlots(env, director.id, options, addonIds, '');
    for (const [index, option] of options.entries()) {
      if (!possible[index]) continue;
      const rule = directorAvailability(director.id, option, addonIds);
      const { sql: availability, values: availabilityValues } = rule;
      if (!(await first(env, `SELECT 1 WHERE ${availability}`, ...availabilityValues))) continue;
      if (duplicate) {
        await recordDuplicate(env, existing.id, channel);
        return accepted;
      }
      const guard = id();
      const customerId = id();
      const statements = [
        statement(
          env,
          `INSERT INTO mutation_guards(id,ok) SELECT ?,CASE WHEN ${availability}
          ${replacement ? `AND EXISTS(SELECT 1 FROM shoots s WHERE s.id=? AND s.version=? AND ${rebookableShoot})` : ''}
          THEN 1 ELSE 0 END`,
          guard,
          ...availabilityValues,
          ...(replacement ? [replacement.id, replacement.version] : []),
        ),
        ...(replacement
          ? [
              statement(
                env,
                "UPDATE shoots SET status='cancelled',cancelled_at=?,cancelled_reason=?,version=version+1 WHERE id=?",
                now.toISOString(),
                REBOOK_REASON,
                replacement.id,
              ),
              statement(
                env,
                "INSERT INTO timeline(id,shoot_id,from_status,to_status,actor_id,actor_name,reason) VALUES(?,?,'calendar_pending','cancelled','system','시스템',?)",
                id(),
                replacement.id,
                REBOOK_REASON,
              ),
            ]
          : []),
        statement(
          env,
          'INSERT INTO customers(id,name,phone) VALUES(?,?,?) ON CONFLICT(phone) DO NOTHING',
          customerId,
          name,
          phone,
        ),
        statement(
          env,
          `INSERT INTO shoots(id,customer_id,access_token_hash,status,package_id,package_snapshot,total_amount,director_id)
          VALUES(?,(SELECT id FROM customers WHERE phone=?),?,?,?,?,?,?)`,
          shootId,
          phone,
          // 기존 NOT NULL UNIQUE 열에 SHA-256 해시와 일치할 수 없는 미발급 값을 둡니다.
          'unissued:' + shootId,
          'survey_pending',
          pack.id,
          JSON.stringify({
            ...pack,
            additionalDifficultyWeight: additionalDifficultyWeight(selected),
          }),
          amount,
          director.id,
        ),
        ...selected.map((item) =>
          statement(
            env,
            'INSERT INTO shoot_addons(shoot_id,addon_id,name,quantity,unit_price) VALUES(?,?,?,?,?)',
            shootId,
            item.addon.id,
            item.addon.name,
            item.quantity,
            item.addon.price,
          ),
        ),
        ...included.map((item) =>
          statement(
            env,
            `INSERT INTO order_items(order_id,item_id,inclusion_type,item_name,quantity,unit_price_krw) SELECT ?,id,'included',name,?,0 FROM addons WHERE id=?`,
            shootId,
            item.quantity,
            item.itemId,
          ),
        ),
        statement(
          env,
          'UPDATE orders SET customer_id=NULL,sales_channel=?,platform_nickname=? WHERE id=?',
          channel,
          platformNickname,
          shootId,
        ),
        statement(
          env,
          "INSERT INTO booking_time_options(id,booking_id,starts_at) SELECT json_extract(value,'$.id'),?,json_extract(value,'$.startsAt') FROM json_each(?)",
          shootId,
          JSON.stringify(options.map(({ startsAt }) => ({ id: id(), startsAt }))),
        ),
        statement(
          env,
          "UPDATE analytics_events SET visitor_id=? WHERE booking_id=? AND event_name='order_completed'",
          validVisit(body.visitorId),
          shootId,
        ),
        statement(
          env,
          `INSERT INTO payments(id,shoot_id,kind,channel,amount,state,provider,provider_transaction_id,confirmed_at)
           VALUES(?,?,'base',?,?,?,?,?,?)`,
          id(),
          shootId,
          channel,
          external && typeof reportedAmount === 'number' ? reportedAmount : amount,
          awaitingConfirmation ? 'pending' : 'confirmed',
          testPg ? 'test_checkout' : external ? null : 'prepaid_registration',
          testPg ? id() : external ? null : shootId,
          awaitingConfirmation ? null : now.toISOString(),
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
          'INSERT INTO timeline(id,shoot_id,to_status,actor_id,actor_name,reason) VALUES(?,?,?,?,?,?)',
          id(),
          shootId,
          'survey_pending',
          registeredBy?.id ?? 'customer',
          registeredBy?.name ?? '고객',
          testPg
            ? '테스트 결제 승인 및 예약 접수 완료'
            : awaitingConfirmation
              ? '플랫폼 결제 확인 대기 · 예약 접수'
              : '선결제 예약 접수 완료',
        ),
        // 결제 확인 전에는 고객 접수 안내 확인 항목을 만들지 않고, 직원이 결제를 확인할 때 만듭니다.
        ...(awaitingConfirmation
          ? []
          : [
              statement(
                env,
                "INSERT INTO notifications(id,shoot_id,kind,body,send_at) VALUES(?,?,'booking',?,?)",
                id(),
                shootId,
                BOOKING_RECEIVED_NOTICE,
                now.toISOString(),
              ),
            ]),
        statement(env, 'DELETE FROM mutation_guards WHERE id=?', guard),
      ];
      try {
        await batch(env, statements);
        return {
          ...accepted,
          ...((demo || customerTest) && {
            bookingStatus: 'complete' as const,
          }),
        };
      } catch (error) {
        if (!(error instanceof DomainError && error.status === 409)) throw error;
        const concurrent = await activeBooking(env, phone);
        if (
          concurrent &&
          !concurrent.rebookable &&
          (demo || (await first(env, `SELECT 1 WHERE ${availability}`, ...availabilityValues)))
        )
          return accepted;
      }
    }
  }
  throw new DomainError(
    'SLOT_UNAVAILABLE',
    '선택한 시간이 방금 마감됐습니다. 다른 시간을 선택해주세요.',
    409,
  );
}
