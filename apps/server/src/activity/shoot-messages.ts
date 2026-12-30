// 촬영에 맞는 카카오 안내와 실제 접수 이력을 조회하고 수동 완료와 중복 발송을 방지합니다.
import { createHmac } from 'node:crypto';
import { DomainError } from '@manspick/domain';
import type { Actor, KakaoDeliveryState, ShootMessagesDTO } from '@manspick/contracts';
import { batch, first, rows, statement } from '../database/statements.ts';
import { hasSolapiCredentials, sendAlimtalk } from '../notifications/send-alimtalk.ts';
import { solapiMobileNumber } from '../notifications/solapi-api.ts';
import type { Env } from '../runtime/env.ts';
import { id } from '../security/crypto.ts';
import { maskPhone } from '../security/phone.ts';
import { director } from '../security/permissions.ts';
import { customerFixtureSnapshot } from '../security/customer-fixture.ts';
import { staffFixtureActor } from '../security/staff-fixtures.ts';
import { settingValue } from '../settings/values.ts';
import { shootDetail } from '../shoots/queries.ts';
import { templates } from './commands.ts';
import {
  manualChannelOnly,
  matchesTemplate,
  prepareTemplate,
  type TransferAccount,
} from './template-rules.ts';

interface KakaoRecord {
  id: string;
  key: string;
  body: string;
  sendAt: string;
  state: Exclude<KakaoDeliveryState, 'manually_confirmed'>;
  previewToken: string;
}

const blockedStates: Partial<Record<KakaoDeliveryState, string>> = {
  accepted: '이미 카카오톡 발송이 접수되었습니다.',
  manually_confirmed: '이미 수동 발송을 완료한 안내입니다.',
  submitting: '카카오톡 발송을 접수하고 있습니다.',
  unknown: '접수 결과를 확인할 수 없습니다. 솔라피 발송 내역을 확인해주세요.',
  rejected: '솔라피가 접수를 거절했습니다. 솔라피에서 승인 템플릿과 거절 사유를 확인해주세요.',
};

async function kakaoRecords(env: Env, shootId: string) {
  if (env.STAFF_WORKSPACE) return [];
  return rows<KakaoRecord>(
    env,
    `SELECT k.id,k.template_key AS key,k.body,k.preview_token AS previewToken,COALESCE(k.accepted_at,k.created_at) AS sendAt,
     CASE WHEN k.accepted_at IS NOT NULL THEN 'accepted'
       WHEN d.state='submitting' AND d.updated_at<? THEN 'unknown' ELSE COALESCE(d.state,'retryable') END AS state
     FROM shoot_kakao_messages k LEFT JOIN solapi_deliveries d ON d.delivery_key=k.id
     WHERE k.shoot_id=? ORDER BY k.created_at DESC`,
    Date.now() - 60_000,
    shootId,
  );
}

async function messageWorkspace(
  env: Env,
  actor: Actor,
  shootId: string,
  selectedKey?: string,
  input?: unknown,
) {
  director(actor);
  const shoot = await shootDetail(env, actor, shootId, false);
  const [catalog, items, records, contact, transferAccount] = await Promise.all([
    templates(env, actor),
    rows<ShootMessagesDTO['items'][number]>(
      env,
      'SELECT id,kind,body,state,send_at AS sendAt FROM notifications WHERE shoot_id=? ORDER BY send_at DESC',
      shootId,
    ),
    kakaoRecords(env, shootId),
    first<{ phone: string; fixture: number }>(
      env,
      `SELECT c.phone,(COALESCE(${customerFixtureSnapshot},0) OR EXISTS(SELECT 1 FROM payments p WHERE p.shoot_id=s.id AND p.provider='test_checkout')) AS fixture
       FROM shoots s JOIN customers c ON c.id=s.customer_id WHERE s.id=?`,
      shootId,
    ),
    settingValue<TransferAccount | null>(env, 'payment_instructions', null),
  ]);
  const phone = contact && solapiMobileNumber(contact.phone);
  let unavailable: string | null = null;
  if (contact?.fixture || shootId.startsWith('demo-') || staffFixtureActor in actor)
    unavailable = '체험 예약에서는 실제 카카오톡을 발송할 수 없습니다.';
  else if (shoot.status === 'cancelled')
    unavailable = '취소된 예약은 카카오톡을 발송할 수 없습니다.';
  else if (shoot.payments.some((p) => p.kind === 'base' && p.state === 'pending'))
    unavailable = '플랫폼 결제를 확인한 뒤 카카오톡을 발송할 수 있습니다.';
  else if (!hasSolapiCredentials(env))
    unavailable = '이 환경에는 카카오톡 발송이 연결되어 있지 않습니다.';
  else if (!phone) unavailable = '고객의 휴대전화 번호를 확인해주세요.';
  else if (shoot.profile?.serviceNotificationConsent !== true)
    unavailable = '예약의 서비스 알림 수신 동의를 확인해주세요.';
  const prepared = catalog.items
    .filter(
      (item) =>
        (!selectedKey || item.key === selectedKey) &&
        item.active &&
        matchesTemplate(item.rules, shoot, actor.role) &&
        (item.key !== 'manual-kmong-review' ||
          shoot.payments.some((p) => p.kind === 'base' && p.channel === 'kmong')),
    )
    .map((item) => {
      const manual = items.find(
        (row) => row.kind === 'template:' + item.key && row.state === 'manually_confirmed',
      );
      const record = records.find((row) => row.key === item.key);
      const deliveryState: KakaoDeliveryState | null = manual
        ? 'manually_confirmed'
        : (record?.state ?? null);
      const { renderedBody, historyBody, missing, variables, manualVariables } = prepareTemplate(
        item.body,
        shoot,
        Boolean(item.solapiTemplateId),
        transferAccount,
        input,
      );
      const previewToken =
        item.solapiTemplateId && hasSolapiCredentials(env) && phone
          ? createHmac('sha256', env.SOLAPI_API_SECRET!.trim())
              .update(
                JSON.stringify([
                  shootId,
                  item.key,
                  phone,
                  env.SOLAPI_PF_ID,
                  item.solapiTemplateId,
                  item.body,
                  renderedBody,
                  variables,
                ]),
              )
              .digest('hex')
          : null;
      let reason = deliveryState && blockedStates[deliveryState];
      if (!reason && manualChannelOnly(item.key))
        reason = '이 안내는 카카오톡 채널에서 직접 발송해주세요.';
      if (!reason && !item.solapiTemplateId)
        reason = '승인된 솔라피 템플릿 ID를 먼저 연결해주세요.';
      if (!reason && unavailable) reason = unavailable;
      if (!reason && missing.length) reason = '발송에 필요한 값이 없습니다. ' + missing.join(', ');
      if (!reason && record && record.previewToken !== previewToken)
        reason = '이전 접수 시도 이후 수신자 또는 문구가 변경되었습니다. 발송 내역을 확인해주세요.';
      return {
        variables,
        historyBody,
        record,
        template: {
          ...item,
          renderedBody,
          deliveryState,
          notificationId: manual?.id ?? record?.id ?? null,
          sent: deliveryState === 'accepted' || deliveryState === 'manually_confirmed',
          sendUnavailableReason: reason || null,
          previewToken,
          manualVariables,
          missingVariables: missing,
        } satisfies ShootMessagesDTO['templates'][number],
      };
    });
  return {
    recipient: { name: shoot.customerName, phoneMasked: maskPhone(contact?.phone ?? '') },
    phone,
    prepared,
    items: [
      ...items,
      ...records.map((record) => ({
        id: record.id,
        kind: 'kakao:' + record.key,
        body: record.body,
        state: record.state,
        sendAt: record.sendAt,
      })),
    ].sort((a, b) => Date.parse(b.sendAt) - Date.parse(a.sendAt)),
  };
}

export async function shootMessages(
  env: Env,
  actor: Actor,
  shootId: string,
): Promise<ShootMessagesDTO> {
  const { recipient, prepared, items } = await messageWorkspace(env, actor, shootId);
  return { recipient, items, templates: prepared.map(({ template }) => template) };
}

function unavailableTemplate(): never {
  throw new DomainError(
    'TEMPLATE_UNAVAILABLE',
    '현재 촬영과 담당자 조건에 맞는 활성 안내가 아닙니다.',
    409,
  );
}

export async function previewShootMessage(
  env: Env,
  actor: Actor,
  shootId: string,
  key: string,
  input?: unknown,
) {
  const { recipient, prepared } = await messageWorkspace(env, actor, shootId, key, input);
  if (!prepared[0]) return unavailableTemplate();
  const { renderedBody, previewToken, sendUnavailableReason, missingVariables } =
    prepared[0].template;
  return { recipient, renderedBody, previewToken, sendUnavailableReason, missingVariables };
}

export async function sendShootMessage(
  env: Env,
  actor: Actor,
  shootId: string,
  key: string,
  body: Record<string, unknown>,
) {
  const { phone, prepared } = await messageWorkspace(env, actor, shootId, key, body.variables);
  const previewToken = body.previewToken;
  const match = prepared.find(({ template }) => template.key === key);
  if (!match) return unavailableTemplate();
  const { template, variables } = match;
  if (!previewToken || typeof previewToken !== 'string' || template.previewToken !== previewToken)
    throw new DomainError(
      'PREVIEW_CHANGED',
      '수신자 또는 안내 내용이 변경되었습니다. 최신 미리보기를 다시 확인해주세요.',
      409,
    );
  if (match.record?.state === 'accepted') {
    if (match.record.previewToken !== previewToken)
      throw new DomainError(
        'MESSAGE_CONFLICT',
        '이 안내는 이전에 확인한 내용으로 이미 접수되었습니다.',
        409,
      );
    return recordAcceptance(env, match.record.id, template.title);
  }
  if (template.sendUnavailableReason || !phone || !template.solapiTemplateId)
    throw new DomainError(
      'SEND_UNAVAILABLE',
      template.sendUnavailableReason || '발송 설정을 확인해주세요.',
      409,
    );
  const delivery = await first<{ id: string; preview_token: string }>(
    env,
    `INSERT INTO shoot_kakao_messages(id,shoot_id,template_key,actor_id,body,preview_token)
     SELECT ?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM notifications WHERE shoot_id=? AND kind=? AND state='manually_confirmed')
     ON CONFLICT(shoot_id,template_key) DO UPDATE SET id=shoot_kakao_messages.id RETURNING id,preview_token`,
    'customer:' + id(),
    shootId,
    key,
    actor.id,
    match.historyBody,
    previewToken,
    shootId,
    'template:' + key,
  );
  if (!delivery || delivery.preview_token !== previewToken)
    throw new DomainError(
      'MESSAGE_CONFLICT',
      '다른 직원이 이미 이 안내를 처리했습니다. 새로고침 후 확인해주세요.',
      409,
    );
  const result = await sendAlimtalk(env, {
    deliveryKey: delivery.id,
    to: phone,
    templateId: template.solapiTemplateId,
    variables,
  });
  if (result.status !== 'accepted') {
    const reason =
      result.status === 'retryable'
        ? result.code === 'SUBMISSION_IN_PROGRESS'
          ? blockedStates.submitting
          : '솔라피가 일시적으로 접수를 제한했습니다. 잠시 후 다시 시도해주세요.'
        : result.status === 'disabled'
          ? '카카오톡 발송 설정을 확인해주세요.'
          : blockedStates[result.status];
    throw new DomainError('KAKAO_SEND_FAILED', reason!, 409);
  }
  return recordAcceptance(env, delivery.id, template.title);
}

// 솔라피 접수 후 D1 기록이 중단되면 같은 키의 재요청에서 최초 담당자의 이력을 복구합니다.
async function recordAcceptance(env: Env, deliveryId: string, title: string) {
  await batch(env, [
    statement(
      env,
      'UPDATE shoot_kakao_messages SET accepted_at=? WHERE id=? AND accepted_at IS NULL',
      new Date().toISOString(),
      deliveryId,
    ),
    statement(
      env,
      `INSERT INTO timeline(id,shoot_id,actor_id,actor_name,reason)
       SELECT ?,k.shoot_id,k.actor_id,s.name,? FROM shoot_kakao_messages k JOIN staff s ON s.id=k.actor_id
       WHERE k.id=? AND changes()>0`,
      id(),
      title + ' · 카카오톡 발송 접수',
      deliveryId,
    ),
  ]);
  return { id: deliveryId, state: 'accepted' as const, externalMessages: true };
}

export async function completeShootMessage(
  env: Env,
  actor: Actor,
  shootId: string,
  key: string,
  input?: unknown,
) {
  const { prepared } = await messageWorkspace(env, actor, shootId, key, input);
  const match = prepared[0];
  if (!match) return unavailableTemplate();
  const template = match.template;
  if (template.deliveryState === 'manually_confirmed')
    return {
      id: template.notificationId!,
      state: 'manually_confirmed' as const,
      externalMessages: false,
    };
  if (
    template.missingVariables.length &&
    (key.startsWith('manual-') || template.manualVariables.length)
  )
    throw new DomainError(
      'MISSING_VARIABLES',
      '발송에 필요한 값을 확인해주세요. ' + template.missingVariables.join(', '),
      409,
    );
  const notificationId = id();
  const pendingKakao = env.STAFF_WORKSPACE
    ? 'SELECT 1 FROM shoot_kakao_messages WHERE shoot_id=? AND template_key=?'
    : `SELECT 1 FROM shoot_kakao_messages k LEFT JOIN solapi_deliveries d ON d.delivery_key=k.id
       WHERE k.shoot_id=? AND k.template_key=? AND (k.accepted_at IS NOT NULL OR d.state IS NOT 'rejected')`;
  await batch(env, [
    statement(
      env,
      `INSERT INTO notifications(id,shoot_id,kind,body,state,send_at)
       SELECT ?,?,?,?,'manually_confirmed',? WHERE NOT EXISTS(${pendingKakao})
       ON CONFLICT DO NOTHING`,
      notificationId,
      shootId,
      'template:' + key,
      match.historyBody,
      new Date().toISOString(),
      shootId,
      key,
    ),
    statement(
      env,
      'INSERT INTO timeline(id,shoot_id,actor_id,actor_name,reason) SELECT ?,?,?,?,? WHERE changes()>0',
      id(),
      shootId,
      actor.id,
      actor.name,
      template.title + ' · 수동 발송 완료 확인 · 시스템 외부 발송 없음',
    ),
  ]);
  const saved = await first<{ id: string }>(
    env,
    "SELECT id FROM notifications WHERE shoot_id=? AND kind=? AND state='manually_confirmed'",
    shootId,
    'template:' + key,
  );
  if (!saved)
    throw new DomainError(
      'MESSAGE_CONFLICT',
      '카카오톡 발송을 이미 요청했습니다. 접수 내역을 확인해주세요.',
      409,
    );
  return { id: saved.id, state: 'manually_confirmed' as const, externalMessages: false };
}
