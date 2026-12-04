// 모의 솔라피 응답으로 알림톡의 요청 서명, 수신번호, 접수 판정과 중복 호출 방지를 검사합니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  submitSolapiAlimtalk,
  type AlimtalkMessage,
} from '../apps/server/src/notifications/solapi-api.ts';

const credentials = { apiKey: 'test-key', apiSecret: 'test-secret', pfId: 'test-channel' };
const message: AlimtalkMessage = {
  deliveryKey: 'staff:assignment:001',
  to: '010-1234-5678',
  templateId: 'test-template',
  variables: { '#{예약번호}': '123' },
};
const accepted = {
  groupInfo: { groupId: 'G4V-test', count: { registeredSuccess: 1, registeredFailed: 0 } },
  messageList: [{ messageId: 'M4V-test', statusCode: '2000' }],
  failedMessageList: [],
};

test('solapi signs each request independently and sends only the approved Kakao template', async () => {
  const calls: Request[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    calls.push(new Request(input, init));
    return Response.json(accepted);
  };
  const encoder = new TextEncoder();
  const verificationKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(credentials.apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const salts = new Set<string>();
  for (const to of [message.to, '+82 10-1234-5678', '+821012345678', '01012345678']) {
    assert.deepEqual(await submitSolapiAlimtalk(credentials, { ...message, to }, fetcher), {
      status: 'accepted',
      groupId: 'G4V-test',
      messageId: 'M4V-test',
    });
  }
  assert.equal(calls.length, 4);
  for (const request of calls) {
    assert.equal(request.method, 'POST');
    assert.equal(request.url, 'https://api.solapi.com/messages/v4/send-many/detail');
    assert.equal(request.redirect, 'error');
    const header = request.headers.get('Authorization') ?? '';
    const match =
      /^HMAC-SHA256 apiKey=test-key, date=([^,]+), salt=([a-f0-9]{32}), signature=([a-f0-9]{64})$/.exec(
        header,
      );
    assert.ok(match);
    const [, date, salt, signature] = match;
    assert.equal(new Date(date).toISOString(), date);
    assert.ok(
      await crypto.subtle.verify(
        'HMAC',
        verificationKey,
        Buffer.from(signature, 'hex'),
        encoder.encode(date + salt),
      ),
    );
    salts.add(salt);
    assert.deepEqual(await request.json(), {
      messages: [
        {
          to: '01012345678',
          type: 'ATA',
          customFields: { deliveryKey: message.deliveryKey },
          kakaoOptions: {
            pfId: credentials.pfId,
            templateId: message.templateId,
            variables: message.variables,
            disableSms: true,
          },
        },
      ],
      showMessageList: true,
    });
  }
  assert.equal(salts.size, calls.length);
});

test('invalid recipients, template IDs and placeholder syntax are rejected before HTTP', async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => {
    calls++;
    return Response.json(accepted);
  };
  for (const to of ['01012abc345678', '0101234567', '+1 01012345678', '+8201012345678']) {
    assert.deepEqual(await submitSolapiAlimtalk(credentials, { ...message, to }, fetcher), {
      status: 'rejected',
      code: 'INVALID_PHONE',
    });
  }
  for (const [change, code] of [
    [{ templateId: '  ' }, 'INVALID_TEMPLATE'],
    [{ deliveryKey: '' }, 'INVALID_DELIVERY_KEY'],
    [{ variables: { 이름: 'Kim' } }, 'INVALID_VARIABLES'],
    [{ variables: { '#{}': 'Kim' } }, 'INVALID_VARIABLES'],
  ] as const) {
    assert.deepEqual(await submitSolapiAlimtalk(credentials, { ...message, ...change }, fetcher), {
      status: 'rejected',
      code,
    });
  }
  assert.equal(calls, 0);
});

test('a failed message in a 2xx response exposes only its status code', async () => {
  const result = await submitSolapiAlimtalk(credentials, message, async () =>
    Response.json({
      failedMessageList: [{ to: message.to, statusCode: '3040', statusMessage: 'private details' }],
      messageList: [],
    }),
  );
  assert.deepEqual(result, { status: 'rejected', code: '3040' });
});

test('ambiguous HTTP or registration receipts never cause a second submission', async () => {
  const cases = [
    [() => new Response(null, { status: 429 }), 'retryable'],
    [() => new Response(null, { status: 403 }), 'rejected'],
    [() => new Response(null, { status: 503 }), 'unknown'],
    [() => new Response(null, { status: 408 }), 'unknown'],
    [() => new Response('truncated JSON'), 'unknown'],
    [() => Response.json({ groupInfo: accepted.groupInfo }), 'unknown'],
    [() => Response.json({ ...accepted, messageList: [] }), 'unknown'],
    [() => Response.json({ failedMessageList: [null] }), 'unknown'],
    [
      () =>
        Response.json({
          ...accepted,
          groupInfo: { groupId: 'G', count: { registeredSuccess: 0, registeredFailed: 1 } },
        }),
      'unknown',
    ],
    [
      () => {
        throw new Error('response lost');
      },
      'unknown',
    ],
  ] as const;
  let calls = 0;
  for (const [reply, status] of cases) {
    const result = await submitSolapiAlimtalk(credentials, message, async () => {
      calls++;
      return reply();
    });
    assert.equal(result.status, status);
  }
  assert.equal(calls, cases.length);
});
