// 예약 화면과 공개 URL의 대응을 서버와 브라우저에서 함께 사용합니다.
const steps = ['', '/details', '/schedule', '/complete'];
export type BookingRoot = '/order' | '/start';

export function bookingStep(path: string) {
  const match = /^\/(?:order|start)(\/.*)?$/.exec(path.replace(/\/$/, ''));
  const index = match ? steps.indexOf(match[1] ?? '') : -1;
  return index === -1 ? null : index + 1;
}

export function bookingPath(root: BookingRoot, step: number) {
  return root + steps[step - 1]!;
}
