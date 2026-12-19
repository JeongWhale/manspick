// 업무 알림과 화면에서 같은 문구를 쓰도록 시각을 서울 시간 기준 한국어 표기로 바꿉니다.
const seoulTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
});
const compactSeoulTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const seoulDate = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  month: 'long',
  day: 'numeric',
});

/** 'long'은 요일·시각까지, 'compact'는 숫자형 날짜·24시간 시각, 'date'는 서울 기준 날짜(예: 11월 10일)만 표시합니다. */
export function dateTime(value: string | null, variant: 'long' | 'compact' | 'date' = 'long') {
  if (!value) return '일정 선택 전';
  const date = new Date(value);
  if (variant === 'date') return seoulDate.format(date);
  if (variant !== 'compact') return seoulTime.format(date);
  const parts = Object.fromEntries(
    compactSeoulTime.formatToParts(date).map(({ type, value: part }) => [type, part]),
  );
  return `${parts.month}/${parts.day} (${parts.weekday}) ${parts.hour}:${parts.minute}`;
}
