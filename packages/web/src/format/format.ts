// 화면에 표시할 금액을 한국 원화 기준으로 바꿉니다.
export function money(value: number) {
  return `${value.toLocaleString('ko-KR')}원`;
}
