// 같은 고객의 촬영 이력을 예약순으로 보여주고 선택한 예약의 상세를 엽니다.
import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import type { CustomerBookingHistoryPageDTO, ShootDetail } from '@manspick/contracts';
import { Button, Notice, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { Dialog } from '@manspick/design-system/patterns';
import { koreaDate } from '@manspick/domain';
import { api } from '@manspick/web/client';
import { BookingProgress } from './booking-progress';
import styles from './shoot-detail.module.css';
import historyStyles from './booking-history.module.css';

export function BookingHistory({
  shootId,
  renderDetail,
  children,
}: {
  shootId: string;
  renderDetail: (id: string, onRead: (shoot: ShootDetail) => void) => ReactNode;
  children: ReactNode;
}) {
  const path = `/shoots/${encodeURIComponent(shootId)}/customer-bookings`;
  const [history, setHistory] = useState<CustomerBookingHistoryPageDTO>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const listId = useId();
  const updateBooking = useCallback(
    ({ id, startsAt, boardStage, status, packageName }: ShootDetail) => {
      setHistory(
        (current) =>
          current && {
            ...current,
            bookings: current.bookings.map((booking) =>
              booking.id === id
                ? { ...booking, startsAt, boardStage: boardStage ?? null, status, packageName }
                : booking,
            ),
          },
      );
    },
    [],
  );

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
  }, [path, attempt]);

  async function loadMore() {
    if (!history?.nextCursor || loading) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ limit: '5', cursor: history.nextCursor });
      const page = await api<CustomerBookingHistoryPageDTO>(path + '?' + params);
      setHistory(
        (current) =>
          current && {
            ...page,
            bookings: [...current.bookings, ...page.bookings],
          },
      );
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setLoading(false);
    }
  }

  const latestId = history?.bookings[0]?.id;
  const isLatest = latestId === shootId;
  const otherBookings = history?.bookings.filter((booking) => booking.id !== shootId) ?? [];
  const otherCount = history ? Math.max(0, history.total - 1) : 0;
  return (
    <Panel className={styles.bookingPanel} aria-label="주문 · 촬영">
      <h2 className={styles.panelTitle}>
        <Icon name="solar/tag-price-bold" size={18} />
        {isLatest ? '최근 주문 · 촬영' : '주문 · 촬영'}
      </h2>
      {children}
      <div className={historyStyles.archive}>
        {!history ? (
          error ? (
            <div className={historyStyles.feedback}>
              <Notice tone="error">{error}</Notice>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setError('');
                  setAttempt(attempt + 1);
                }}
              >
                촬영 이력 다시 불러오기
              </Button>
            </div>
          ) : (
            <p role="status" className={historyStyles.note}>
              촬영 이력 확인 중…
            </p>
          )
        ) : otherCount > 0 ? (
          <div className={historyStyles.disclosure}>
            <Button
              size="sm"
              variant="ghost"
              className={historyStyles.toggle}
              aria-expanded={expanded}
              aria-controls={listId}
              trailingIcon={<Icon name="solar/alt-arrow-down-linear" size={18} />}
              onClick={() => {
                setExpanded(!expanded);
                if (!expanded && !otherBookings.length && !error) void loadMore();
              }}
            >
              <span className={historyStyles.title}>
                <Icon name="clock" size={18} />
                {isLatest ? '과거 촬영' : '다른 촬영'} {otherCount}건
              </span>
              <span className={historyStyles.toggleAction}>{expanded ? '접기' : '더보기'}</span>
            </Button>
            <div id={listId} className={historyStyles.entries} hidden={!expanded}>
              {otherBookings.length > 0 && (
                <ul className={historyStyles.list} aria-label="다른 주문과 촬영">
                  {otherBookings.map((booking) => (
                    <li key={booking.id}>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-haspopup="dialog"
                        className={historyStyles.booking}
                        onClick={() => setSelectedId(booking.id)}
                      >
                        <span className={historyStyles.bookingTitle}>
                          <strong>{booking.packageName}</strong>
                          {booking.id === latestId && (
                            <span className={historyStyles.latest}>최근 예약</span>
                          )}
                        </span>
                        <span className={historyStyles.dates}>
                          <span>
                            촬영일{' '}
                            <b>
                              {booking.startsAt ? (
                                <time dateTime={booking.startsAt}>
                                  {koreaDate(new Date(booking.startsAt))}
                                </time>
                              ) : (
                                '미정'
                              )}
                            </b>
                          </span>
                          <span>
                            예약일{' '}
                            <time dateTime={booking.createdAt}>
                              {koreaDate(new Date(booking.createdAt))}
                            </time>
                          </span>
                        </span>
                        <Icon className={historyStyles.linkArrow} name="arrow" size={18} />
                      </Button>
                      <BookingProgress boardStage={booking.boardStage} status={booking.status} />
                    </li>
                  ))}
                </ul>
              )}
              {error && <Notice tone="error">{error}</Notice>}
              {history.nextCursor && (
                <Button
                  className={historyStyles.more}
                  size="sm"
                  variant="ghost"
                  loading={loading}
                  onClick={loadMore}
                >
                  {error
                    ? '촬영 이력 다시 불러오기'
                    : loading
                      ? '촬영 이력 불러오는 중'
                      : '다음 촬영 이력 보기'}
                </Button>
              )}
            </div>
          </div>
        ) : (
          <p className={historyStyles.note}>
            <Icon name="clock" size={16} />
            과거 촬영 0건
          </p>
        )}
      </div>
      <Dialog
        open={Boolean(selectedId)}
        onOpenChange={(open) => {
          if (!open) setSelectedId(undefined);
        }}
        title="촬영 상세"
        className={historyStyles.dialog}
      >
        {selectedId && (
          <div
            className={historyStyles.detailScroll}
            role="region"
            aria-label="선택한 촬영 정보"
            tabIndex={0}
          >
            {renderDetail(selectedId, updateBooking)}
          </div>
        )}
      </Dialog>
    </Panel>
  );
}
