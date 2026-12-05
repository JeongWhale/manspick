// 직원이 내 알림에서 담당 촬영의 배정, 일정과 설문 소식을 확인합니다.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { StaffInboxDTO, StaffInboxItemDTO, StaffInboxReadDTO } from '@manspick/contracts';
import {
  Badge,
  Button,
  EmptyState,
  Loading,
  Notice,
  Panel,
  Switch,
} from '@manspick/design-system/components';
import { Icon, type IconName } from '@manspick/design-system/icons';
import { Dialog } from '@manspick/design-system/patterns';
import { api } from '@manspick/web/client';
import { dateTime } from '@manspick/web/format';
import { staffInboxChanged } from '../shell/inbox-bell';
import { shootHref } from '../workspace/model';
import styles from './staff-inbox.module.css';

const notificationTypes: Record<
  StaffInboxItemDTO['kind'],
  { label: string; icon: IconName; guide: string; defaultBody?: string }
> = {
  assignment: {
    label: '촬영 배정',
    icon: 'camera',
    guide: '촬영의 디렉터나 CS 담당자로 새로 배정된 직원이 받습니다.',
    defaultBody: '새 촬영이 배정되었습니다.',
  },
  schedule_confirmed: {
    label: '촬영 일정 확정',
    icon: 'calendar',
    guide: '담당 디렉터가 일시와 장소를 확정하면 해당 촬영의 디렉터와 CS 담당자가 받습니다.',
    defaultBody: '담당 촬영 일정이 확정되었습니다.',
  },
  staff_schedule_updated: {
    label: '운영팀 일정 확정·변경',
    icon: 'calendar',
    guide:
      '대표나 운영 직원이 촬영 일시·장소를 확정하거나 변경하면 담당 디렉터와 CS 담당자가 받습니다.',
  },
  survey_submitted: {
    label: '설문 제출 완료',
    icon: 'solar/document-text-bold',
    guide:
      '디렉터 배정 후, 촬영 일정이 확정되기 전에 고객이 설문을 처음 제출하면 그 디렉터에게 알립니다.',
  },
  time_options_resubmitted: {
    label: '희망 일정 재제출',
    icon: 'clock',
    guide: '고객이 기존 희망 일정을 새 후보로 바꿔 제출하면 담당 디렉터가 받습니다.',
  },
};

function inboxOrder(a: StaffInboxItemDTO, b: StaffInboxItemDTO) {
  const group = Number(Boolean(a.readAt)) - Number(Boolean(b.readAt));
  if (group) return group;
  const byTime = Date.parse(b.createdAt) - Date.parse(a.createdAt);
  if (byTime) return byTime;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

function appendInboxPage(current: StaffInboxItemDTO[], incoming: StaffInboxItemDTO[]) {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) {
    const readAt = item.readAt ?? byId.get(item.id)?.readAt ?? null;
    byId.set(item.id, { ...item, readAt });
  }
  return [...byId.values()];
}

export function StaffInbox() {
  const [guideOpen, setGuideOpen] = useState(false);
  const [page, setPage] = useState<StaffInboxDTO>();
  const [request, setRequest] = useState({ cursor: '', unreadOnly: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const readRevision = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    const revision = readRevision.current;
    const query = new URLSearchParams();
    if (request.cursor) query.set('cursor', request.cursor);
    if (request.unreadOnly) query.set('unread', '1');
    api<StaffInboxDTO>(query.size ? `/staff/inbox?${query}` : '/staff/inbox', {
      signal: controller.signal,
    })
      .then((next) => {
        if (controller.signal.aborted) return;
        setPage((previous) =>
          previous && request.cursor
            ? {
                ...next,
                items: appendInboxPage(previous.items, next.items),
                unreadCount:
                  revision === readRevision.current ? next.unreadCount : previous.unreadCount,
              }
            : next,
        );
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [request]);

  function loadPage(cursor: string, unreadOnly = request.unreadOnly) {
    setError('');
    setLoading(true);
    if (request.unreadOnly !== unreadOnly) setPage(undefined);
    setRequest({ cursor, unreadOnly });
  }

  function confirmRead(id: string, result: StaffInboxReadDTO) {
    readRevision.current += 1;
    setPage(
      (previous) =>
        previous && {
          ...previous,
          unreadCount: result.unreadCount,
          items: previous.items.map((item) =>
            item.id === id ? { ...item, readAt: result.readAt } : item,
          ),
        },
    );
    window.dispatchEvent(new Event(staffInboxChanged));
  }

  const nextCursor = page?.nextCursor;
  const messages = useMemo(() => {
    const visible = (page?.items ?? []).filter((item) => !request.unreadOnly || !item.readAt);
    return visible.sort(inboxOrder);
  }, [page?.items, request.unreadOnly]);
  return (
    <Panel className={styles.inbox} aria-labelledby="staff-inbox-title">
      <header className={styles.heading}>
        <div className={styles.headingTitle}>
          <div className={styles.titleWithHelp}>
            <h2 id="staff-inbox-title">내 알림</h2>
            <Button
              variant="ghost"
              size="sm"
              className={styles.helpButton}
              aria-label="알림 종류 보기"
              title="알림 종류 보기"
              aria-haspopup="dialog"
              onClick={() => setGuideOpen(true)}
            >
              <Icon name="solar/question-circle-bold" size={20} />
            </Button>
          </div>
          {page && page.items.length > 0 && (
            <span className={styles.summary} role="status">
              {page.unreadCount > 0 ? (
                <>
                  미확인 <strong>{page.unreadCount}건</strong>
                </>
              ) : (
                '모두 읽음'
              )}
            </span>
          )}
        </div>
        <Switch
          className={styles.filter}
          label="미확인만 보기"
          checked={request.unreadOnly}
          onCheckedChange={(checked) => loadPage('', checked)}
        />
      </header>
      <Dialog open={guideOpen} onOpenChange={setGuideOpen} title="알림 종류">
        <dl className={styles.guideList}>
          {Object.entries(notificationTypes).map(([kind, { label, guide }]) => (
            <div key={kind}>
              <dt>{label}</dt>
              <dd>{guide}</dd>
            </div>
          ))}
        </dl>
      </Dialog>
      {page &&
        (messages.length ? (
          <ul className={styles.list}>
            {messages.map((message) => (
              <InboxItem key={message.id} message={message} onRead={confirmRead} />
            ))}
          </ul>
        ) : (
          !nextCursor && (
            <EmptyState
              title={request.unreadOnly ? '미확인 알림이 없습니다' : '아직 받은 알림이 없습니다'}
              description={
                request.unreadOnly
                  ? undefined
                  : '담당 촬영의 배정, 설문 제출, 희망 일정 재제출과 일정 확정·변경 소식이 여기에 표시됩니다.'
              }
            />
          )
        ))}
      {loading && !page && <Loading />}
      {error && <Notice tone="error">{error}</Notice>}
      {error ? (
        <Button size="sm" variant="secondary" onClick={() => loadPage(request.cursor)}>
          다시 불러오기
        </Button>
      ) : nextCursor ? (
        <Button
          size="sm"
          variant="secondary"
          loading={loading}
          onClick={() => loadPage(nextCursor)}
        >
          더 보기
        </Button>
      ) : null}
    </Panel>
  );
}

function InboxItem({
  message,
  onRead,
}: {
  message: StaffInboxItemDTO;
  onRead: (id: string, result: StaffInboxReadDTO) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const { id, kind, readAt, customerName, startsAt, createdAt, bookingId, status, deliveryQueued } =
    message;
  const type = notificationTypes[kind] ?? { label: '촬영 알림', icon: 'bell' };

  async function confirm(openShoot: boolean) {
    if (pending.current) return;
    if (!readAt) {
      const controller = new AbortController();
      pending.current = controller;
      setSaving(true);
      setError('');
      try {
        const result = await api<StaffInboxReadDTO>(`/staff/inbox/${encodeURIComponent(id)}/read`, {
          method: 'POST',
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        onRead(id, result);
      } catch (cause) {
        if (!controller.signal.aborted) setError((cause as Error).message);
        return;
      } finally {
        pending.current = null;
        if (!controller.signal.aborted) setSaving(false);
      }
    }
    if (openShoot) window.location.assign(shootHref(bookingId));
  }

  return (
    <li className={styles.item} data-unread={!readAt || undefined}>
      <span className={styles.typeIcon} aria-hidden="true">
        <Icon name={type.icon} size={21} />
      </span>
      <div className={styles.content}>
        <div>
          <div className={styles.titleRow}>
            <h3>{type.label}</h3>
            <span className={styles.readState}>{readAt ? '읽음' : '미확인'}</span>
          </div>
          <p className={styles.customer}>
            고객 <span>{customerName}</span>
          </p>
        </div>
        <div>
          <p className={styles.schedule}>
            <Icon name="clock" size={15} />
            {startsAt ? (
              <>
                <span>촬영 일시</span> <time dateTime={startsAt}>{dateTime(startsAt)}</time>
              </>
            ) : (
              '촬영 일시 미정'
            )}
          </p>
          <div className={styles.meta}>
            <time dateTime={createdAt}>받은 시각 {dateTime(createdAt, 'compact')}</time>
            {status === 'failed' ? (
              <Badge tone="red">카카오 발송 확인 필요</Badge>
            ) : status === 'sent' ? (
              <Badge tone="green">카카오 발송 접수</Badge>
            ) : deliveryQueued ? (
              <Badge>카카오 발송 대기</Badge>
            ) : null}
          </div>
        </div>
        {message.body && message.body !== type.defaultBody && (
          <p className={styles.body}>{message.body}</p>
        )}
      </div>
      <div className={styles.actions}>
        {bookingId && (
          <Button
            size="sm"
            variant="secondary"
            trailingIcon={<Icon name="arrow" size={15} />}
            disabled={saving}
            onClick={() => void confirm(true)}
          >
            촬영 상세 보기
          </Button>
        )}
        {!readAt && (
          <Button
            size="sm"
            variant="secondary"
            trailingIcon={<Icon name="check" size={15} />}
            disabled={saving}
            onClick={() => void confirm(false)}
          >
            읽음
          </Button>
        )}
      </div>
      {error && (
        <Notice className={styles.error} tone="error">
          {error}
        </Notice>
      )}
    </li>
  );
}
