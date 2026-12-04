// 직원의 미확인 담당 알림 수를 표시하고 개인 알림함으로 연결합니다.
import { useEffect, useState } from 'react';
import type { StaffInboxUnreadCountDTO } from '@manspick/contracts';
import { NavItem } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { api } from '@manspick/web/client';
import { viewHref } from '../workspace/model';
import styles from './admin-shell.module.css';

export const staffInboxChanged = 'staff-inbox-changed';

export function InboxBell({ active }: { active: boolean }) {
  const [count, setCount] = useState<number>();

  useEffect(() => {
    let pending: AbortController | undefined;
    function refresh() {
      if (document.hidden) return;
      pending?.abort();
      const request = new AbortController();
      pending = request;
      api<StaffInboxUnreadCountDTO>('/staff/inbox/unread-count', { signal: request.signal })
        .then(({ unreadCount }) => {
          if (!request.signal.aborted) setCount(unreadCount);
        })
        .catch(() => {
          if (!request.signal.aborted) setCount(undefined);
        });
    }
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener(staffInboxChanged, refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      pending?.abort();
      window.clearInterval(timer);
      window.removeEventListener(staffInboxChanged, refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  const label = count === undefined ? '담당 알림' : `담당 알림, 미확인 ${count}개`;
  return (
    <NavItem
      href={viewHref('inbox')}
      active={active}
      aria-label={label}
      title={label}
      className={styles.inboxBell}
      icon={<Icon name="bell" size={22} />}
    >
      {count !== undefined && count > 0 && (count > 99 ? '99+' : count)}
    </NavItem>
  );
}
