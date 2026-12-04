// 같은 고객의 이전 예약을 요청할 때만 읽고 선택한 촬영의 상세로 이동합니다.
import Link from 'next/link';
import { useEffect, useId, useState, type ReactNode } from 'react';
import type { CustomerBookingHistoryPageDTO } from '@manspick/contracts';
import { Button, Notice, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { koreaDate } from '@manspick/domain';
import { api } from '@manspick/web/client';
import { shootHref } from '../workspace/model';
import styles from './shoot-detail.module.css';

export function BookingHistory({ shootId, children }: { shootId: string; children: ReactNode }) {
  const path = `/shoots/${encodeURIComponent(shootId)}/customer-bookings`;
  const [history, setHistory] = useState<CustomerBookingHistoryPageDTO>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);
  const listId = useId();

  useEffect(() => {
    const controller = new AbortController();
    api<CustomerBookingHistoryPageDTO>(path + '?limit=1', { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) setHistory(data);
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [path]);

  async function loadMore() {
    if (loading) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ limit: history?.nextCursor ? '5' : '1' });
      if (history?.nextCursor) params.set('cursor', history.nextCursor);
      const page = await api<CustomerBookingHistoryPageDTO>(path + '?' + params);
      setHistory({
        bookings: [...(history?.bookings ?? []), ...page.bookings],
        nextCursor: page.nextCursor,
      });
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const otherBookings = history?.bookings.filter((booking) => booking.id !== shootId) ?? [];
  return (
    <Panel className={styles.bookingPanel} aria-label="주문 · 촬영">
      <h2 className={styles.panelTitle}>
        <Icon name="solar/tag-price-bold" size={18} />
        {history?.bookings[0]?.id === shootId ? '최근 주문 · 촬영' : '주문 · 촬영'}
      </h2>
      {children}
      <div className={styles.historyFooter}>
        <Button
          size="sm"
          variant="ghost"
          trailingIcon={<Icon name="solar/alt-arrow-down-linear" size={16} />}
          disabled={!history && !error}
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => {
            setExpanded(!expanded);
            if (!expanded && (!history || (history.nextCursor && !otherBookings.length)))
              void loadMore();
          }}
        >
          {expanded ? '촬영 이력 접기' : '과거 촬영 더보기'}
        </Button>
        <div id={listId} hidden={!expanded}>
          <div className={styles.stackSmall}>
            {expanded && otherBookings.length > 0 && (
              <ul className={styles.historyList} aria-label="다른 주문과 촬영">
                {otherBookings.map((booking) => (
                  <li key={booking.id}>
                    <Link href={shootHref(booking.id)} prefetch={false}>
                      <strong>{booking.packageName}</strong>
                      <span>
                        {booking.id === history?.bookings[0]?.id ? '최근 예약' : '예약'}{' '}
                        {koreaDate(new Date(booking.createdAt))} · 촬영{' '}
                        {booking.startsAt ? koreaDate(new Date(booking.startsAt)) : '일정 미정'}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {error && <Notice tone="error">{error}</Notice>}
            {expanded &&
              !loading &&
              !error &&
              history &&
              !history.nextCursor &&
              !otherBookings.length && <p className={styles.caption}>다른 촬영 이력이 없습니다.</p>}
            {expanded && (history?.nextCursor || loading || error) && (
              <Button size="sm" variant="secondary" loading={loading} onClick={loadMore}>
                {error ? '촬영 이력 다시 불러오기' : '촬영 이력 더 불러오기'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </Panel>
  );
}
