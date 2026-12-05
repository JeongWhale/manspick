// 촬영의 상태 이름과 순서, 직원 역할을 정의합니다.

export const STATUS_DEFINITIONS = [
  // 촬영 당일 이전에는 수납과 확정 일정으로 단계를 결정합니다.
  ['new_inquiry', '신규 문의', null],
  ['options_review', '옵션 확인중', null],
  ['options_complete', '옵션 선택 완료', null],
  ['calendar_pending', '캘린더 선택 대기', null],
  ['calendar_selected', '고객 일정 선택 완료', null],
  ['director_assigned', '디렉터 자동 배정 완료', null],
  ['booking_confirmed', '촬영일 확정 안내 준비', null],
  ['survey_pending', '설문 작성 대기', null],
  ['survey_submitted', '설문 제출 완료', null],
  ['preparing', '촬영 준비중', null],
  ['reminder_ready', '전날 리마인드 준비', null],
  ['shoot_day', '촬영 당일 대기', 3],
  ['arrived', '고객 도착', 3],
  ['addons_in_progress', '부가서비스 진행중', 3],
  ['outfit_checked', '의상 점검 완료', 3],
  ['shooting', '촬영중', 3],
  ['mid_check', '중간 확인 완료', 3],
  ['shoot_complete', '촬영 완료 / 마무리 안내 완료', 4],
  ['delivered', '전달 완료', 5],
  ['review_requested', '후기 요청 준비', 5],
  ['review_pending', '후기 확인 대기', 5],
  ['review_confirmed', '후기 확인 완료', 6],
  ['originals_pending', '원본 전달 대기', 6],
  ['originals_delivered', '원본 전달 완료', 6],
  ['follow_up', '후속관리중', 6],
] as const;

export type ShootStatus = (typeof STATUS_DEFINITIONS)[number][0] | 'cancelled';

export const STATUSES = STATUS_DEFINITIONS.map(([id, label, stage], index) => ({
  id,
  label,
  stage,
  order: index + 1,
}));

export const BOARD_STAGE_LABELS = [
  '예약 및 결제 완료 (일정 대기)',
  '촬영 준비중 (일정 확정)',
  '촬영 당일',
  '촬영 완료',
  '보정 및 전달 완료 (촬영 후 10일 이내)',
  '후기 및 설문 완료 (촬영 후 10일 이내)',
] as const;

export const STAGE_LABELS = BOARD_STAGE_LABELS;

export function statusInfo(status: string) {
  // 과거 이력의 상태도 원래 이름으로 표시합니다.
  if (status === 'payment_pending')
    return { id: status, label: '결제 확인 대기', stage: null, order: 0 };
  return (
    STATUSES.find((item) => item.id === status) ?? {
      id: 'cancelled',
      label: '취소',
      stage: null,
      order: 0,
    }
  );
}

// 업무 권한의 경계는 오늘 날짜에 따라 바뀌는 보드 단계와 독립적으로 검사합니다.
export function statusInRange(status: ShootStatus, first: ShootStatus, last: ShootStatus) {
  const { order } = statusInfo(status);
  return order > 0 && order >= statusInfo(first).order && order <= statusInfo(last).order;
}
