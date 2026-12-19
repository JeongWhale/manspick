// 서버 상태를 고객이 볼 화면과 domain의 고객 진행 단계로 연결합니다.
import { customerStageOf, koreaDate, statusInfo, statusInRange } from '@manspick/domain';
import type { CustomerStage, ShootStatus } from '@manspick/domain';

export type CustomerScene =
  'home' | 'payment' | 'survey' | 'survey-complete' | 'preparation' | 'plan' | 'shoot-day';

// 각 화면이 속한 여정 단계를 domain 단계 매핑으로 번호에 연결합니다.
export const sceneSteps: Partial<Record<CustomerScene, CustomerStage>> = {
  payment: customerStageOf('booking'),
  survey: customerStageOf('details'),
  'survey-complete': customerStageOf('details'),
  preparation: customerStageOf('preparation'),
  plan: customerStageOf('preparation'),
  'shoot-day': customerStageOf('shoot'),
};

export type JourneyState =
  | 'options'
  | 'payment'
  | 'survey'
  | 'preparation'
  | 'shoot-day'
  | 'results'
  | 'complete'
  | 'cancelled';

type JourneyInput = {
  status: ShootStatus;
  startsAt: string | null;
  paymentState: string;
  survey?: { submittedAt: string | null; answers?: Record<string, unknown> } | null;
};

type Journey = { state: JourneyState; stage: CustomerStage | 0; scene: CustomerScene | null };

export function isShootToday(startsAt: string | null, now = new Date()) {
  if (!startsAt) return false;
  const start = new Date(startsAt);
  return Number.isFinite(start.getTime()) && koreaDate(start) === koreaDate(now);
}

export function resolveJourney(shoot: JourneyInput, now = new Date()): Journey {
  const { status } = shoot;
  if (shoot.status === 'cancelled') return { state: 'cancelled', stage: 0, scene: null };
  if (statusInRange(status, 'new_inquiry', 'options_complete'))
    return { state: 'options', stage: customerStageOf('booking'), scene: 'home' };
  const beforeFieldWork = statusInRange(status, 'calendar_pending', 'shoot_day');
  if (beforeFieldWork && shoot.paymentState !== 'confirmed')
    return { state: 'payment', stage: customerStageOf('booking'), scene: 'payment' };
  const survey = { state: 'survey', stage: customerStageOf('details'), scene: 'survey' } as const;
  if (beforeFieldWork && !shoot.survey?.submittedAt) return survey;
  // 촬영을 마친 뒤에는 상태의 단계 매핑이 그대로 고객 단계가 됩니다.
  const afterShoot = statusInRange(status, 'shoot_complete', 'follow_up');
  const { customerStage } = statusInfo(status);
  if (afterShoot && customerStage !== null) {
    const done = shoot.status === 'delivered' || shoot.status === 'originals_delivered';
    return { state: done ? 'complete' : 'results', stage: customerStage, scene: null };
  }
  if (statusInRange(status, 'shoot_day', 'mid_check') || isShootToday(shoot.startsAt, now))
    return { state: 'shoot-day', stage: customerStageOf('shoot'), scene: 'shoot-day' };
  if (shoot.survey?.submittedAt)
    return { state: 'preparation', stage: customerStageOf('preparation'), scene: 'preparation' };
  return survey;
}
