// 설문 답변 값을 디렉터 화면에 한 줄 문구로 표시합니다.

/** 배열 답변(예: 촬영 목적 purposes)은 ' · '로 잇고, 비어 있으면 '미입력'을 돌려줍니다. */
export function surveyAnswer(value: unknown): string {
  if (Array.isArray(value)) {
    const items = value.filter((item) => typeof item === 'string' && item.trim());
    return items.length ? items.join(' · ') : '미입력';
  }
  if (value === null || value === undefined || value === '') return '미입력';
  return String(value);
}
