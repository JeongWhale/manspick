// 누가 언제 어떤 이유로 촬영 진행을 바꿨는지 시간순 기록을 보여줍니다.
import { statusInfo } from '@manspick/domain';
import { useState } from 'react';
import { Badge, Button, Notice, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import type { ShootDetail, ShootTimelinePageDTO } from '@manspick/contracts';
import { api } from '@manspick/web/client';
import { dateTime } from '@manspick/web/format';
import styles from './shoot-detail.module.css';
import operations from './operations.module.css';

export function ShootTimeline({ shoot }: { shoot: ShootDetail }) {
  // 새 기록이 들어오면 최신 다섯 건부터 다시 시작합니다.
  return (
    <TimelineEntries
      key={JSON.stringify([shoot.id, shoot.timeline[0]?.id, shoot.timelineNextCursor])}
      shoot={shoot}
    />
  );
}

function TimelineEntries({ shoot }: { shoot: ShootDetail }) {
  const [limit, setLimit] = useState(5);
  const [older, setOlder] = useState<ShootTimelinePageDTO>({
    items: [],
    nextCursor: shoot.timelineNextCursor,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const entries = [...shoot.timeline, ...older.items];

  async function loadMore() {
    if (loading) return;
    if (entries.length <= limit && older.nextCursor) {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ cursor: older.nextCursor });
        const page = await api<ShootTimelinePageDTO>(
          `/shoots/${encodeURIComponent(shoot.id)}/timeline?${params}`,
        );
        setOlder({ items: [...older.items, ...page.items], nextCursor: page.nextCursor });
      } catch (cause) {
        setError((cause as Error).message);
        return;
      } finally {
        setLoading(false);
      }
    }
    setLimit(limit + 5);
  }
  return (
    <Panel className={styles.summaryPanel}>
      <h3 className={styles.panelTitle}>
        <Icon name="clock" size={18} />
        변경 기록
      </h3>
      {!shoot.timeline.length ? (
        <p className={operations.hint}>아직 변경 기록이 없습니다.</p>
      ) : (
        <ol className={operations.timeline}>
          {entries.slice(0, limit).map((entry) => (
            <li key={entry.id}>
              <div className={operations.eventTitle}>
                <strong>{entry.reason}</strong>
                {entry.to && <Badge>{statusInfo(entry.to).label}</Badge>}
              </div>
              <p>
                {entry.actorName} ·{' '}
                <time dateTime={entry.createdAt}>{dateTime(entry.createdAt)}</time>
              </p>
            </li>
          ))}
        </ol>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {(entries.length > limit || older.nextCursor) && (
        <Button size="sm" variant="secondary" loading={loading} onClick={loadMore}>
          변경 기록 더보기
        </Button>
      )}
    </Panel>
  );
}
