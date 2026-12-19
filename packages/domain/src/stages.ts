// 촬영 진행 단계의 유일한 원본입니다. 상태가 속한 여정 단계를 한 곳에서 정하고,
// 직원 6단계와 고객 5단계는 이 여정 단계를 묶어서 만듭니다.

// 여정 단계의 순서입니다. 직원·고객 단계의 경계는 모두 이 목록의 경계 중 하나입니다.
// 결제 후 일정을 기다리는 동안 고객은 이미 내 정보를 입력하므로 scheduling은 직원 1·고객 2단계입니다.
export const SHOOT_STAGES = [
  { key: 'booking', staffStage: 1, customerStage: 1 },
  { key: 'scheduling', staffStage: 1, customerStage: 2 },
  { key: 'details', staffStage: 2, customerStage: 2 },
  { key: 'preparation', staffStage: 2, customerStage: 3 },
  { key: 'shoot', staffStage: 3, customerStage: 4 },
  { key: 'complete', staffStage: 4, customerStage: 5 },
  { key: 'delivery', staffStage: 5, customerStage: 5 },
  { key: 'review', staffStage: 6, customerStage: 5 },
] as const;

export type ShootStageKey = (typeof SHOOT_STAGES)[number]['key'];
export type StaffStage = (typeof SHOOT_STAGES)[number]['staffStage'];
export type CustomerStage = (typeof SHOOT_STAGES)[number]['customerStage'];

// 진행 보드·고객 상세·디렉터 화면·안내 조건에 쓰는 직원 단계 이름과 기한입니다.
export const STAFF_STAGES = [
  { stage: 1, label: '예약 및 결제 완료', timing: '일정 대기' },
  { stage: 2, label: '촬영 준비중', timing: '일정 확정' },
  { stage: 3, label: '촬영 당일', timing: null },
  { stage: 4, label: '촬영 완료', timing: null },
  { stage: 5, label: '보정 및 전달 완료', timing: '촬영 후 10일 이내' },
  { stage: 6, label: '후기 및 설문 완료', timing: '촬영 후 10일 이내' },
] as const satisfies readonly { stage: StaffStage; label: string; timing: string | null }[];

export const STAFF_STAGE_LABELS = STAFF_STAGES.map(({ label }) => label);

// 기한을 괄호로 붙인 직원 단계 이름입니다(API와 안내 조건 선택지에서 사용).
export const BOARD_STAGE_LABELS = STAFF_STAGES.map(({ label, timing }) =>
  timing ? `${label} (${timing})` : label,
);

// 고객 화면의 진행 표시에 쓰는 이름입니다.
export const CUSTOMER_STAGE_LABELS = [
  '예약 및 결제',
  '내 정보 입력',
  '촬영 준비',
  '촬영',
  '결과물 수령',
] as const;

function stageDefinition(key: ShootStageKey) {
  return SHOOT_STAGES.find((item) => item.key === key)!;
}

export function staffStageOf(key: ShootStageKey): StaffStage {
  return stageDefinition(key).staffStage;
}

export function customerStageOf(key: ShootStageKey): CustomerStage {
  return stageDefinition(key).customerStage;
}
