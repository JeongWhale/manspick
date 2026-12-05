// 고객 상태가 올바른 원본 화면과 행동으로 연결되는지 확인합니다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveJourney } from '../apps/frontend-customer-page/src/features/customer/journey.ts';

const now = new Date('2026-11-06T03:00:00Z');
const base = {
  startsAt: '2026-11-09T04:00:00Z',
  paymentState: 'confirmed',
  survey: { submittedAt: null, answers: {} },
};

test('pending payment stays before survey and opens the payment details', () => {
  const journey = resolveJourney(
    { ...base, status: 'calendar_selected', paymentState: 'pending' },
    now,
  );
  assert.equal(journey.state, 'payment');
  assert.equal(journey.scene, 'payment');
  assert.equal(journey.stage, 1);
});

test('unsubmitted survey and submitted preparation use separate customer tasks', () => {
  assert.equal(resolveJourney({ ...base, status: 'survey_pending' }, now).scene, 'survey');
  const submitted = resolveJourney(
    {
      ...base,
      status: 'survey_submitted',
      survey: { submittedAt: '2026-11-05T03:00:00Z', answers: {} },
    },
    now,
  );
  assert.equal(submitted.state, 'preparation');
  assert.equal(submitted.scene, 'preparation');
  assert.equal(submitted.stage, 3);
});

test('sharing a plan early never completes an unsubmitted customer survey', () => {
  for (const status of ['preparing', 'reminder_ready'] as const) {
    const journey = resolveJourney({ ...base, status }, now);
    assert.equal(journey.state, 'survey');
    assert.equal(journey.scene, 'survey');
    assert.equal(journey.stage, 2);
  }
  assert.equal(
    resolveJourney({ ...base, status: 'preparing', startsAt: now.toISOString() }, now).state,
    'survey',
  );
  assert.equal(
    resolveJourney({ ...base, status: 'preparing', paymentState: 'pending' }, now).state,
    'payment',
  );
  assert.deepEqual(resolveJourney({ ...base, status: 'arrived' }, now), {
    state: 'shoot-day',
    stage: 4,
    scene: 'shoot-day',
  });
});

test('shoot-day home begins at Seoul midnight and does not replace completed shooting', () => {
  const shoot = {
    ...base,
    status: 'preparing' as const,
    startsAt: '2026-11-06T04:00:00Z',
    survey: { submittedAt: '2026-11-05T03:00:00Z', answers: {} },
  };
  assert.equal(resolveJourney(shoot, new Date('2026-11-05T14:59:59Z')).state, 'preparation');
  assert.equal(resolveJourney(shoot, new Date('2026-11-05T15:00:00Z')).state, 'shoot-day');
  assert.equal(resolveJourney({ ...shoot, startsAt: null }, now).state, 'preparation');
  assert.equal(resolveJourney({ ...shoot, startsAt: 'invalid' }, now).state, 'preparation');
  assert.deepEqual(resolveJourney({ ...shoot, status: 'shoot_complete' }, now), {
    state: 'results',
    stage: 5,
    scene: null,
  });
});

test('post-shoot statuses show the results step and explicit delivery completes it', () => {
  for (const status of ['review_pending', 'originals_pending', 'follow_up'] as const) {
    const journey = resolveJourney({ ...base, status }, now);
    assert.deepEqual(journey, { state: 'results', stage: 5, scene: null });
  }
  for (const status of ['delivered', 'originals_delivered'] as const) {
    assert.deepEqual(resolveJourney({ ...base, status }, now), {
      state: 'complete',
      stage: 5,
      scene: null,
    });
  }
});

test('cancelled shoots expose no next business action', () => {
  const journey = resolveJourney({ ...base, status: 'cancelled' }, now);
  assert.equal(journey.state, 'cancelled');
  assert.equal(journey.scene, null);
  assert.equal(journey.stage, 0);
});
