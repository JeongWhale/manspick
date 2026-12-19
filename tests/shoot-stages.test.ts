// 25개 상태마다 직원 단계와 고객 단계가 같은 단계 매핑에서 나오고 실제 계산과 어긋나지 않는지 표로 확인합니다.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import {
  CUSTOMER_STAGE_LABELS,
  SHOOT_STAGES,
  STAFF_STAGE_LABELS,
  STATUS_DEFINITIONS,
  STATUSES,
  statusInfo,
} from '../packages/domain/src/index.ts';
import type { ShootStatus } from '../packages/domain/src/index.ts';
import { boardStageSql } from '../apps/server/src/shoots/access.ts';
import {
  resolveJourney,
  sceneSteps,
} from '../apps/frontend-customer-page/src/features/customer/journey.ts';

// 상태 | 여정 단계 | 직원 단계 | 고객 단계
const table: [ShootStatus, string, string, string][] = [
  ['new_inquiry', 'booking', '예약 및 결제 완료', '예약 및 결제'],
  ['options_review', 'booking', '예약 및 결제 완료', '예약 및 결제'],
  ['options_complete', 'booking', '예약 및 결제 완료', '예약 및 결제'],
  ['calendar_pending', 'scheduling', '예약 및 결제 완료', '내 정보 입력'],
  ['calendar_selected', 'scheduling', '예약 및 결제 완료', '내 정보 입력'],
  ['director_assigned', 'details', '촬영 준비중', '내 정보 입력'],
  ['booking_confirmed', 'details', '촬영 준비중', '내 정보 입력'],
  ['survey_pending', 'details', '촬영 준비중', '내 정보 입력'],
  ['survey_submitted', 'preparation', '촬영 준비중', '촬영 준비'],
  ['preparing', 'preparation', '촬영 준비중', '촬영 준비'],
  ['reminder_ready', 'preparation', '촬영 준비중', '촬영 준비'],
  ['shoot_day', 'shoot', '촬영 당일', '촬영'],
  ['arrived', 'shoot', '촬영 당일', '촬영'],
  ['addons_in_progress', 'shoot', '촬영 당일', '촬영'],
  ['outfit_checked', 'shoot', '촬영 당일', '촬영'],
  ['shooting', 'shoot', '촬영 당일', '촬영'],
  ['mid_check', 'shoot', '촬영 당일', '촬영'],
  ['shoot_complete', 'complete', '촬영 완료', '결과물 수령'],
  ['delivered', 'delivery', '보정 및 전달 완료', '결과물 수령'],
  ['review_requested', 'delivery', '보정 및 전달 완료', '결과물 수령'],
  ['review_pending', 'delivery', '보정 및 전달 완료', '결과물 수령'],
  ['review_confirmed', 'review', '후기 및 설문 완료', '결과물 수령'],
  ['originals_pending', 'review', '후기 및 설문 완료', '결과물 수령'],
  ['originals_delivered', 'review', '후기 및 설문 완료', '결과물 수령'],
  ['follow_up', 'review', '후기 및 설문 완료', '결과물 수령'],
];

const today = '2026-11-06';
const now = new Date('2026-11-06T03:00:00Z');

// 상태에 맞는 일반적인 주문 사실(결제 완료, 단계에 맞는 확정 일정과 설문 제출)을 만듭니다.
function nominalFacts(status: ShootStatus) {
  const { stageKey, order } = statusInfo(status);
  const startsAt =
    stageKey === 'booking' || stageKey === 'scheduling'
      ? null
      : stageKey === 'details' || stageKey === 'preparation'
        ? '2026-11-09T04:00:00Z'
        : stageKey === 'shoot'
          ? '2026-11-06T04:00:00Z'
          : '2026-11-01T04:00:00Z';
  const submitted = order >= statusInfo('survey_submitted').order;
  return {
    status,
    startsAt,
    paymentState: 'confirmed',
    survey: { submittedAt: submitted ? '2026-11-02T03:00:00Z' : null, answers: {} },
  };
}

function serverBoardStage(db: DatabaseSync, facts: ReturnType<typeof nominalFacts>) {
  const row = db
    .prepare(
      `SELECT ${boardStageSql(`'${today}'`)} AS stage
       FROM (SELECT ? AS status, ? AS payment_state, ? AS scheduled_at)`,
    )
    .get(facts.status, facts.paymentState, facts.startsAt)!;
  return row.stage as number | null;
}

test('every status has one stage row and both audiences read it from the same mapping', () => {
  assert.deepEqual(
    table.map(([status]) => status),
    STATUS_DEFINITIONS.map(([id]) => id),
  );
  for (const [status, key, staff, customer] of table) {
    const info = statusInfo(status);
    assert.equal(info.stageKey, key, status);
    assert.equal(STAFF_STAGE_LABELS[info.stage! - 1], staff, status);
    assert.equal(CUSTOMER_STAGE_LABELS[info.customerStage! - 1], customer, status);
  }
  for (const status of ['cancelled', 'payment_pending']) {
    const info = statusInfo(status);
    assert.equal(info.stageKey, null);
    assert.equal(info.stage, null);
    assert.equal(info.customerStage, null);
  }
});

test('staff and customer stages only change on boundaries of the shared stage list', () => {
  for (const audience of ['staffStage', 'customerStage'] as const) {
    const numbers = SHOOT_STAGES.map((item) => item[audience]);
    // 각 단계 번호는 원본 목록에서 한 번만 연속으로 나타나고 1부터 빠짐없이 커집니다.
    numbers.forEach((value, index) => {
      const previous = numbers[index - 1] ?? 0;
      assert.ok(value === previous || value === previous + 1, `${audience} ${index}`);
    });
  }
  assert.equal(Math.max(...SHOOT_STAGES.map((item) => item.staffStage)), STAFF_STAGE_LABELS.length);
  assert.equal(
    Math.max(...SHOOT_STAGES.map((item) => item.customerStage)),
    CUSTOMER_STAGE_LABELS.length,
  );
  // 상태 순서를 따라가도 직원·고객 단계는 되돌아가지 않습니다.
  STATUSES.forEach((item, index) => {
    const previous = STATUSES[index - 1];
    if (!previous) return;
    assert.ok(item.stage >= previous.stage, item.id);
    assert.ok(item.customerStage >= previous.customerStage, item.id);
  });
});

test('server board and customer journey compute the mapped stage for each status', (t) => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  for (const [status] of table) {
    const facts = nominalFacts(status);
    const info = statusInfo(status);
    assert.equal(serverBoardStage(db, facts), info.stage, `staff ${status}`);
    assert.equal(resolveJourney(facts, now).stage, info.customerStage, `customer ${status}`);
  }
});

test('customer scenes point at the customer stage of their own task', () => {
  assert.equal(CUSTOMER_STAGE_LABELS[sceneSteps.payment! - 1], '예약 및 결제');
  assert.equal(CUSTOMER_STAGE_LABELS[sceneSteps.survey! - 1], '내 정보 입력');
  assert.equal(CUSTOMER_STAGE_LABELS[sceneSteps['survey-complete']! - 1], '내 정보 입력');
  assert.equal(CUSTOMER_STAGE_LABELS[sceneSteps.preparation! - 1], '촬영 준비');
  assert.equal(CUSTOMER_STAGE_LABELS[sceneSteps.plan! - 1], '촬영 준비');
  assert.equal(CUSTOMER_STAGE_LABELS[sceneSteps['shoot-day']! - 1], '촬영');
});
