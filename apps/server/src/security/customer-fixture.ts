// 두 체험 고객을 식별하고 서버가 검증한 체험 세션만 표시합니다.
export const customerFixtureSession = Symbol('customerFixtureSession');
export const customerFixtureSnapshot =
  "CASE WHEN json_valid(s.package_snapshot) THEN json_extract(s.package_snapshot,'$.customerPageFixture') END=s.id";

export function customerFixtureShootId(last4: string) {
  return last4 === '1001' ? 'demo-page-survey' : last4 === '1002' ? 'demo-page-prep' : null;
}
