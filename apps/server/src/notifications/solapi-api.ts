// 솔라피 알림톡 한 건을 서명해 요청하고, 응답에서 접수 여부와 추적 번호를 확인합니다.
import { createHmac, randomBytes } from 'node:crypto';

export interface SolapiCredentials {
  apiKey: string;
  apiSecret: string;
  pfId: string;
}

export interface AlimtalkMessage {
  deliveryKey: string;
  to: string;
  templateId: string;
  variables?: Record<string, string>;
}

export type SolapiResult =
  | { status: 'accepted'; groupId: string; messageId: string }
  | { status: 'rejected' | 'unknown' | 'retryable'; code: string };

const endpoint = 'https://api.solapi.com/messages/v4/send-many/detail';

export function solapiMobileNumber(value: string) {
  const mobile = /^(?:010|\+82[ -]?10)[ -]?(\d{4})[ -]?(\d{4})$/.exec(value?.trim());
  return mobile ? '010' + mobile[1] + mobile[2] : null;
}

function authorization({ apiKey, apiSecret }: SolapiCredentials) {
  const date = new Date().toISOString();
  const salt = randomBytes(16).toString('hex');
  const signature = createHmac('sha256', apiSecret)
    .update(date + salt)
    .digest('hex');
  return `HMAC-SHA256 apiKey=${apiKey}, date=${date}, salt=${salt}, signature=${signature}`;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function registration(value: unknown): SolapiResult {
  const unknown = { status: 'unknown', code: 'UNEXPECTED_RECEIPT' } as const;
  if (!record(value) || !Array.isArray(value.failedMessageList)) return unknown;
  const failed = value.failedMessageList;
  const messages = value.messageList;
  if (
    failed.length === 1 &&
    (messages === undefined || (Array.isArray(messages) && !messages.length))
  ) {
    const detail: unknown = failed[0];
    if (
      record(detail) &&
      typeof detail.statusCode === 'string' &&
      /^\d{4}$/.test(detail.statusCode)
    )
      return { status: 'rejected', code: detail.statusCode };
    return unknown;
  }
  if (failed.length || !Array.isArray(messages) || messages.length !== 1) return unknown;
  const entry: unknown = messages[0];
  const group = value.groupInfo;
  if (
    !record(group) ||
    !record(entry) ||
    typeof group.groupId !== 'string' ||
    !group.groupId.trim() ||
    typeof entry.messageId !== 'string' ||
    !entry.messageId.trim() ||
    entry.statusCode !== '2000' ||
    (record(group.count) &&
      (group.count.registeredSuccess !== 1 || group.count.registeredFailed !== 0))
  )
    return unknown;
  return { status: 'accepted', groupId: group.groupId, messageId: entry.messageId };
}

export async function submitSolapiAlimtalk(
  credentials: SolapiCredentials,
  message: AlimtalkMessage,
  fetcher: typeof fetch = fetch,
): Promise<SolapiResult> {
  const mobile = solapiMobileNumber(message.to);
  if (!mobile) return { status: 'rejected', code: 'INVALID_PHONE' };
  if (!message.templateId?.trim()) return { status: 'rejected', code: 'INVALID_TEMPLATE' };
  if (!message.deliveryKey?.trim() || message.deliveryKey.length > 100)
    return { status: 'rejected', code: 'INVALID_DELIVERY_KEY' };
  const variables = message.variables;
  if (
    variables !== undefined &&
    (!record(variables) ||
      Object.entries(variables).some(
        ([key, value]) => !/^#\{[^{}\r\n]+\}$/.test(key) || typeof value !== 'string',
      ))
  )
    return { status: 'rejected', code: 'INVALID_VARIABLES' };
  if (!credentials.apiKey?.trim() || !credentials.apiSecret || !credentials.pfId?.trim())
    return { status: 'rejected', code: 'INVALID_CREDENTIALS' };

  try {
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authorization(credentials) },
      redirect: 'error',
      signal: AbortSignal.timeout(4000),
      body: JSON.stringify({
        messages: [
          {
            to: mobile,
            type: 'ATA',
            kakaoOptions: {
              pfId: credentials.pfId,
              templateId: message.templateId,
              variables,
              disableSms: true,
            },
            customFields: { deliveryKey: message.deliveryKey },
          },
        ],
        showMessageList: true,
      }),
    });
    if (response.ok) return registration(await response.json());
    const code = `HTTP_${response.status}`;
    if (response.status === 429) return { status: 'retryable', code };
    if (response.status >= 400 && response.status < 500 && response.status !== 408)
      return { status: 'rejected', code };
    return { status: 'unknown', code };
  } catch {
    // 응답 유실 전 접수됐을 수 있어 한 번의 호출에서는 요청을 되풀이하지 않습니다.
    return { status: 'unknown', code: 'NO_VALID_RESPONSE' };
  }
}
