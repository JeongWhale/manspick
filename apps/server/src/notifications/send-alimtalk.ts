// 업무 알림 키마다 솔라피 접수 결과를 보관해 동시 실행과 응답 유실 시 중복 발송을 막습니다.
import { createHash } from 'node:crypto';
import { first, statement } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import {
  solapiMobileNumber,
  submitSolapiAlimtalk,
  type AlimtalkMessage,
  type SolapiResult,
} from './solapi-api.ts';

export type { AlimtalkMessage } from './solapi-api.ts';

interface Receipt {
  request_hash: string;
  state: SolapiResult['status'] | 'submitting';
  group_id: string | null;
  message_id: string | null;
  code: string | null;
  updated_at: number;
}

export function isLiveAlimtalkEnvironment(env: Env) {
  return env.LOCAL_DEMO !== 'true' && !env.ADMIN_TEST && !env.CUSTOMER_TEST && !env.STAFF_WORKSPACE;
}

export function hasSolapiCredentials(env: Env) {
  return Boolean(
    isLiveAlimtalkEnvironment(env) &&
    env.SOLAPI_API_KEY?.trim() &&
    env.SOLAPI_API_SECRET?.trim() &&
    env.SOLAPI_PF_ID?.trim(),
  );
}

export async function sendAlimtalk(
  env: Env,
  input: AlimtalkMessage,
): Promise<SolapiResult | { status: 'disabled' }> {
  if (!hasSolapiCredentials(env)) return { status: 'disabled' };
  if (typeof input.deliveryKey !== 'string' || !/^[a-zA-Z0-9:_./-]{1,100}$/.test(input.deliveryKey))
    return { status: 'rejected', code: 'INVALID_DELIVERY_KEY' };
  const to = solapiMobileNumber(input.to);
  if (!to) return { status: 'rejected', code: 'INVALID_PHONE' };
  const message: AlimtalkMessage = {
    deliveryKey: input.deliveryKey,
    templateId: input.templateId,
    to,
    variables: input.variables && { ...input.variables },
  };

  const credentials = {
    apiKey: env.SOLAPI_API_KEY!.trim(),
    apiSecret: env.SOLAPI_API_SECRET!.trim(),
    pfId: env.SOLAPI_PF_ID!.trim(),
  };
  const variables = Object.keys(message.variables ?? {})
    .sort()
    .map((key) => [key, message.variables![key]]);
  const hash = createHash('sha256')
    .update(
      JSON.stringify([
        message.deliveryKey,
        credentials.pfId,
        message.to,
        message.templateId,
        variables,
      ]),
    )
    .digest('hex');
  const claimed = await first<{ delivery_key: string }>(
    env,
    `INSERT INTO solapi_deliveries(delivery_key,request_hash,state,updated_at)
     VALUES(?,?,'submitting',?)
     ON CONFLICT(delivery_key) DO UPDATE SET state='submitting',updated_at=excluded.updated_at,code=NULL
       WHERE state='retryable' AND request_hash=excluded.request_hash RETURNING delivery_key`,
    message.deliveryKey,
    hash,
    Date.now(),
  );
  if (!claimed) {
    const saved = await first<Receipt>(
      env,
      'SELECT * FROM solapi_deliveries WHERE delivery_key=?',
      message.deliveryKey,
    );
    if (!saved) throw new Error('Missing Solapi delivery receipt');
    if (saved.request_hash !== hash) return { status: 'rejected', code: 'DELIVERY_KEY_CONFLICT' };
    if (saved.state === 'accepted')
      return { status: 'accepted', groupId: saved.group_id!, messageId: saved.message_id! };
    if (saved.state === 'submitting')
      return Date.now() - saved.updated_at < 60_000
        ? { status: 'retryable', code: 'SUBMISSION_IN_PROGRESS' }
        : { status: 'unknown', code: 'INTERRUPTED_SUBMISSION' };
    return { status: saved.state, code: saved.code! };
  }

  const result = await submitSolapiAlimtalk(credentials, message);
  await statement(
    env,
    `UPDATE solapi_deliveries SET state=?,group_id=?,message_id=?,code=?,updated_at=?
     WHERE delivery_key=? AND state='submitting'`,
    result.status,
    result.status === 'accepted' ? result.groupId : null,
    result.status === 'accepted' ? result.messageId : null,
    result.status === 'accepted' ? null : result.code,
    Date.now(),
    message.deliveryKey,
  ).run();
  return result;
}
