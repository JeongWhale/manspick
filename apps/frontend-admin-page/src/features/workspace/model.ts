// 운영 메뉴와 역할 이름, 화면별 목록 의존성을 한곳에 모읍니다.
import type { StaffRole } from '@manspick/domain';

export type View =
  | 'dashboard'
  | 'board'
  | 'search'
  | 'calendar'
  | 'inbox'
  | 'templates'
  | 'packages'
  | 'settings'
  | 'my-schedule'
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

type MenuItem = { id: View; label: string; icon: string; inDevelopment?: boolean };

const board: MenuItem = { id: 'board', label: '진행 보드', icon: 'board' };
const personalSchedule: MenuItem = {
  id: 'my-schedule',
  label: '내 스케줄',
  icon: 'calendar',
  inDevelopment: true,
};
const menu: MenuItem[] = [
  board,
  { id: 'search', label: '고객 검색', icon: 'search' },
  { id: 'calendar', label: '디렉터 배정', icon: 'calendar', inDevelopment: true },
  personalSchedule,
  { id: 'settings', label: '운영 설정', icon: 'settings', inDevelopment: true },
];

// 디렉터는 Figma A2의 하단 탭·사이드바처럼 담당 업무만 모은 메뉴를 씁니다.
const directorMenu: MenuItem[] = [
  { id: 'dashboard', label: '대시보드', icon: 'board' },
  { id: 'my-schedule', label: '내 고객', icon: 'people' },
  { id: 'my-days-off', label: '스케줄', icon: 'calendar' },
  { id: 'inbox', label: '알림', icon: 'bell' },
  { id: 'profile', label: '내 정보', icon: 'solar/user-bold' },
];

/** 디렉터 전용 화면(대시보드·하단 탭)을 쓰는 세션인지 알려줍니다. 공개 체험(fixture)은 기존 화면을 유지합니다. */
export function usesDirectorConsole(role: StaffRole, fixture = false): boolean {
  return role === 'director' && !fixture;
}

export function visibleMenu(role: StaffRole, fixture = false): MenuItem[] {
  if (usesDirectorConsole(role, fixture)) return directorMenu;
  if (!fixture) return menu;
  const accounts: MenuItem = { id: 'accounts', label: '직원 목록', icon: 'people' };
  return role === 'director' ? [board, personalSchedule, accounts] : [board, accounts];
}

const sections = {
  templates: ['settings', 'templates'],
  packages: ['settings', 'packages'],
  accounts: ['settings', 'accounts'],
  'my-days-off': ['my-schedule', 'days-off'],
  inbox: ['my-schedule', 'inbox'],
} as const;

export function menuParent(view: View, directorConsole = false): View {
  if (view === 'today') return 'my-schedule';
  if (directorConsole && (view === 'my-days-off' || view === 'inbox')) return view;
  if (Object.hasOwn(sections, view)) return sections[view as keyof typeof sections][0];
  return view;
}

export function viewHref(view: View, fixture = false): string {
  if (view === 'today') return '/?view=my-schedule&group=today';
  if (!(fixture && view === 'accounts') && Object.hasOwn(sections, view)) {
    const [parent, section] = sections[view as keyof typeof sections];
    return '/?view=' + parent + '&section=' + section;
  }
  return '/?view=' + view;
}

export function resolveView(requested: string | null, role: StaffRole, fixture = false): View {
  switch (requested) {
    case 'board':
    case 'accounts':
    case 'profile':
      return requested;
    case 'my-customers':
    case 'my-schedule':
    case 'today':
      if (role === 'director') return requested === 'today' ? 'today' : 'my-schedule';
      return fixture ? 'board' : 'my-days-off';
  }
  if (fixture) return 'board';
  const home: View = role === 'director' ? 'dashboard' : 'board';
  switch (requested) {
    case 'dashboard':
      return home;
    case 'detail':
      return 'search';
    case 'notifications':
      return 'inbox';
    case 'followups':
      return 'settings';
    case 'search':
    case 'calendar':
    case 'templates':
    case 'packages':
    case 'settings':
    case 'my-days-off':
    case 'inbox':
      return requested;
    default:
      return home;
  }
}

export function viewFromSearch(params: URLSearchParams, role: StaffRole, fixture = false): View {
  const parent = params.get('view');
  const section = params.get('section');
  const nested = Object.entries(sections).find(
    ([, [view, key]]) => parent === view && section === key,
  );
  const today = parent === 'my-schedule' && params.get('group') === 'today';
  return resolveView(nested?.[0] ?? (today ? 'today' : parent), role, fixture);
}

export function detailScreen(requested: string | null, role: StaffRole): DetailScreen {
  if (role === 'director' && (requested === 'field' || requested === 'manage')) return requested;
  return 'overview';
}

export function shootHref(
  shoot: string | { id: string; customerId?: string },
  screen?: DetailScreen,
): string {
  if (typeof shoot !== 'string' && shoot.customerId)
    return customerHref(shoot.customerId, shoot.id, screen);
  const id = typeof shoot === 'string' ? shoot : shoot.id;
  return `/shoots/${encodeURIComponent(id)}${screen ? `?screen=${screen}` : ''}`;
}

export function customerHref(customerId: string, shootId?: string, screen?: DetailScreen): string {
  const query = new URLSearchParams();
  if (shootId) query.set('shoot', shootId);
  if (screen) query.set('screen', screen);
  return `/user/${encodeURIComponent(customerId)}${query.size ? `?${query}` : ''}`;
}
