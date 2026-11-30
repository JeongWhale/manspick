// 운영 메뉴와 역할 이름, 화면별 목록 의존성을 한곳에 모읍니다.
import type { StaffRole } from '@manspick/domain';

export type View =
  | 'board'
  | 'search'
  | 'calendar'
  | 'requests'
  | 'notifications'
  | 'templates'
  | 'packages'
  | 'followups'
  | 'settings'
  | 'my-customers'
  | 'today'
  | 'accounts'
  | 'my-days-off'
  | 'profile';

export type DetailScreen = 'overview' | 'manage' | 'field';

export const roles: {
  id: StaffRole;
  label: string;
}[] = [
  { id: 'admin', label: '대표' },
  { id: 'staff', label: '운영 직원' },
  { id: 'director', label: '디렉터' },
];

export const developmentNotice = '개발도중 임시 화면입니다.';

export const menu: { id: View; label: string; icon: string; inDevelopment?: boolean }[] = [
  { id: 'board', label: '고객 보드', icon: 'board' },
  { id: 'search', label: '고객 검색', icon: 'search' },
  { id: 'calendar', label: '디렉터 배정·스케줄', icon: 'calendar', inDevelopment: true },
  { id: 'templates', label: '안내 템플릿', icon: 'solar/document-text-bold', inDevelopment: true },
  { id: 'notifications', label: '발송 대기', icon: 'chat', inDevelopment: true },
  { id: 'packages', label: '패키지·옵션', icon: 'solar/tag-price-bold', inDevelopment: true },
  { id: 'followups', label: '후속 이벤트', icon: 'solar/gift-bold', inDevelopment: true },
  { id: 'settings', label: '운영 설정', icon: 'settings', inDevelopment: true },
];

const directorMenu: typeof menu = [
  { id: 'my-customers', label: '내 고객', icon: 'people', inDevelopment: true },
  { id: 'today', label: '오늘 촬영', icon: 'camera', inDevelopment: true },
];

const personalMenu: typeof menu = [
  { id: 'profile', label: '내 정보', icon: 'solar/user-bold', inDevelopment: true },
  { id: 'my-days-off', label: '근무 불가일', icon: 'calendar', inDevelopment: true },
];

export function visibleMenu(role: StaffRole, fixture = false) {
  const accounts = {
    id: 'accounts',
    label: fixture ? '직원 목록' : '직원 계정 관리',
    icon: 'people',
    inDevelopment: !fixture,
  } as const;
  const shared = fixture
    ? [menu[0]!, accounts, personalMenu[0]!]
    : [...menu, accounts, ...personalMenu];
  return role === 'director' ? [...shared, ...directorMenu] : shared;
}

export function resolveView(requested: string | null, role: StaffRole, fixture = false): View {
  const available = visibleMenu(role, fixture);
  if (!fixture && requested === 'requests') return requested;
  const view = requested === 'detail' ? 'search' : requested;
  return available.find((item) => item.id === view)?.id ?? available[0]!.id;
}

export function needsShootList(view: View) {
  return view === 'my-customers' || view === 'today';
}

export function requestedView(role: StaffRole = 'staff', fixture = false): View {
  return resolveView(new URLSearchParams(window.location.search).get('view'), role, fixture);
}

export function detailScreen(requested: string | null, role: StaffRole): DetailScreen {
  if (role === 'director' && (requested === 'field' || requested === 'manage')) return requested;
  return 'overview';
}

export function shootHref(id: string, screen?: DetailScreen): string {
  return `/shoots/${encodeURIComponent(id)}${screen ? `?screen=${screen}` : ''}`;
}
