// 역할별 운영 메뉴와 로그인한 직원 정보를 공통 사이드바에 보여주고, 디렉터는 Figma A2처럼 모바일 하단 탭을 씁니다.
import Link from 'next/link';
import { useEffect, useRef, type ReactNode } from 'react';
import { manspickWordmark } from '@manspick/design-system/assets';
import { AppBar, AppBarBrand, Button, NavItem, Notice } from '@manspick/design-system/components';
import { Icon, type IconName } from '@manspick/design-system/icons';
import type { Actor } from '@manspick/contracts';
import { InboxBell } from './inbox-bell';
import {
  developmentNotice,
  menuParent,
  roles,
  usesDirectorConsole,
  viewHref,
  visibleMenu,
  type View,
} from '../workspace/model';
import styles from './admin-shell.module.css';

type Props = {
  actor: Actor;
  view: View | 'metrics' | 'shoot-detail';
  fixture?: boolean;
  busy: boolean;
  onNavigate?: (view: View) => void;
  onLogout: () => Promise<void>;
  children: ReactNode;
};

export function AdminShell({ actor, view, fixture, busy, onNavigate, onLogout, children }: Props) {
  const navigation = useRef<HTMLElement>(null);
  useEffect(() => {
    const menu = navigation.current;
    const active = menu?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!menu || !active) return;
    // 좁은 화면에서는 본문의 스크롤 위치를 유지하며 선택한 메뉴만 가로로 드러냅니다.
    const resize = new ResizeObserver(() => {
      if (menu.scrollWidth <= menu.clientWidth) return;
      const bounds = menu.getBoundingClientRect();
      const link = active.getBoundingClientRect();
      if (link.right > bounds.right) menu.scrollLeft += link.right - bounds.right;
      else if (link.left < bounds.left) menu.scrollLeft += link.left - bounds.left;
    });
    resize.observe(menu);
    return () => resize.disconnect();
  }, [view]);
  if (actor.role === 'customer') return null;
  const roleLabel = actor.isCeo ? '대표' : roles.find((role) => role.id === actor.role)?.label;
  const director = usesDirectorConsole(actor.role, fixture);
  const items = visibleMenu(actor.role, fixture);
  const activeMenu =
    director && view === 'shoot-detail'
      ? 'my-schedule'
      : view === 'metrics' || view === 'shoot-detail' || (fixture && view === 'accounts')
        ? view
        : menuParent(view, director);
  const showDevelopmentNotice =
    view === 'metrics' ||
    (view === 'profile' && !director) ||
    items.some((item) => item.id === activeMenu && item.inDevelopment);
  return (
    <div className={styles.shell} data-console={director ? 'director' : undefined}>
      <aside className={styles.sidebar}>
        <AppBar
          className={styles.sidebarHeader}
          actions={!fixture && <InboxBell key={actor.id} active={view === 'inbox'} />}
          brand={
            <>
              <Link href="/" aria-label="MANSPICK OS 운영 홈">
                {director ? (
                  // eslint-disable-next-line @next/next/no-img-element -- 디자인 시스템의 SVG 워드마크라 이미지 최적화가 필요 없습니다.
                  <img
                    className={styles.wordmark}
                    src={manspickWordmark}
                    alt="MANSPICK"
                    width={118}
                    height={15}
                  />
                ) : (
                  <AppBarBrand />
                )}
              </Link>
              <span className={styles.roleCaption}>
                {fixture ? '가상 예약 배정' : director ? 'DIRECTOR CONSOLE' : roleLabel}
              </span>
            </>
          }
        />
        <nav ref={navigation} className={styles.navigation} aria-label="운영 메뉴">
          {items.map((item) => (
            <NavItem
              key={item.id}
              href={viewHref(item.id, fixture)}
              active={activeMenu === item.id}
              badge={item.inDevelopment && '(개발중)'}
              className={`${styles.navItem} ${director && item.id === 'inbox' ? styles.desktopOnly : ''}`}
              icon={<Icon name={item.icon as IconName} size={18} />}
              onClick={
                onNavigate
                  ? (event) => {
                      if (
                        event.ctrlKey ||
                        event.metaKey ||
                        event.shiftKey ||
                        event.altKey ||
                        event.button !== 0
                      )
                        return;
                      event.preventDefault();
                      onNavigate(item.id);
                    }
                  : undefined
              }
            >
              {item.label}
            </NavItem>
          ))}
          {!fixture && !director && (
            <NavItem
              href="/metrics"
              active={view === 'metrics'}
              badge="(개발중)"
              className={`${styles.navItem} ${styles.metricsLink}`}
              icon={<Icon name="board" size={18} />}
            >
              통계
            </NavItem>
          )}
        </nav>
        <div className={styles.sidebarBottom}>
          <div className={styles.identity}>
            <a
              className={styles.profileLink}
              href={viewHref('profile')}
              aria-label="내 정보"
              title="내 정보"
              aria-current={view === 'profile' ? 'page' : undefined}
            >
              <span className={styles.avatar} aria-hidden="true">
                {actor.name.slice(0, 1)}
              </span>
              <div className={styles.identityText}>
                <strong>{actor.name}</strong>
                <span>{director ? `${roleLabel} · 내 정보` : '내 정보'}</span>
              </div>
            </a>
            <Button
              size="sm"
              variant="ghost"
              aria-label="로그아웃"
              loading={busy}
              onClick={onLogout}
            >
              <Icon name="logout" size={17} />
            </Button>
          </div>
        </div>
      </aside>
      <div className={styles.content}>
        <main id="main" className={styles.main}>
          {showDevelopmentNotice && (
            <Notice className={styles.developmentNotice}>{developmentNotice}</Notice>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
