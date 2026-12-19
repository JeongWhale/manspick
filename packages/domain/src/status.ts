// 촬영의 상태 이름과 순서, 각 상태가 속한 진행 단계를 정의합니다.
import { customerStageOf, staffStageOf } from './stages.ts';
import type { ShootStageKey } from './stages.ts';

// 셋째 칸이 상태 → 여정 단계의 유일한 매핑입니다(단계 정의는 stages.ts).
// 실제 화면은 촬영 전 주문을 수납·확정 일정(직원)이나 결제·설문 제출(고객)로 같은 단계 안에서 다시 놓습니다.
export const STATUS_DEFINITIONS = [
  ['new_inquiry', '신규 문의', 'booking'],
  ['options_review', '옵션 확인중', 'booking'],
  ['options_complete', '옵션 선택 완료', 'booking'],
  ['calendar_pending', '캘린더 선택 대기', 'scheduling'],
  ['calendar_selected', '고객 일정 선택 완료', 'scheduling'],
  ['director_assigned', '디렉터 자동 배정 완료', 'details'],
  ['booking_confirmed', '촬영일 확정 안내 준비', 'details'],
  ['survey_pending', '설문 작성 대기', 'details'],
  ['survey_submitted', '설문 제출 완료', 'preparation'],
  ['preparing', '촬영 준비중', 'preparation'],
  ['reminder_ready', '전날 리마인드 준비', 'preparation'],
  ['shoot_day', '촬영 당일 대기', 'shoot'],
  ['arrived', '고객 도착', 'shoot'],
  ['addons_in_progress', '부가서비스 진행중', 'shoot'],
  ['outfit_checked', '의상 점검 완료', 'shoot'],
  ['shooting', '촬영중', 'shoot'],
  ['mid_check', '중간 확인 완료', 'shoot'],
  ['shoot_complete', '촬영 완료 / 마무리 안내 완료', 'complete'],
  ['delivered', '전달 완료', 'delivery'],
  ['review_requested', '후기 요청 준비', 'delivery'],
  ['review_pending', '후기 확인 대기', 'delivery'],
  ['review_confirmed', '후기 확인 완료', 'review'],
  ['originals_pending', '원본 전달 대기', 'review'],
  ['originals_delivered', '원본 전달 완료', 'review'],
  ['follow_up', '후속관리중', 'review'],
] as const satisfies readonly (readonly [string, string, ShootStageKey])[];

export type ShootStatus = (typeof STATUS_DEFINITIONS)[number][0] | 'cancelled';

export const STATUSES = STATUS_DEFINITIONS.map(([id, label, stageKey], index) => ({
  id,
  label,
  stageKey,
  stage: staffStageOf(stageKey),
  customerStage: customerStageOf(stageKey),
  order: index + 1,
}));

export function statusInfo(status: string) {
  // 과거 이력의 상태도 원래 이름으로 표시합니다.
  if (status === 'payment_pending')
    return {
      id: status,
      label: '결제 확인 대기',
      stageKey: null,
      stage: null,
      customerStage: null,
      order: 0,
    };
  return (
    STATUSES.find((item) => item.id === status) ?? {
      id: 'cancelled',
      label: '취소',
      stageKey: null,
      stage: null,
      customerStage: null,
      order: 0,
    }
  );
}

// 업무 권한의 경계는 오늘 날짜에 따라 바뀌는 보드 단계와 독립적으로 검사합니다.
export function statusInRange(status: ShootStatus, first: ShootStatus, last: ShootStatus) {
  const { order } = statusInfo(status);
  return order > 0 && order >= statusInfo(first).order && order <= statusInfo(last).order;
}
