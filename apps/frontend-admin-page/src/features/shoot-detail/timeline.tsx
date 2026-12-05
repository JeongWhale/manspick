// 최근 변경 세 건을 보여주고 나머지 이력은 스크롤 가능한 대화상자에서 조회합니다.
import { useState } from 'react';
import type { ShootDetail, ShootTimelinePageDTO, TimelineDTO } from '@manspick/contracts';
import { Badge, Button, Notice, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { Dialog } from '@manspick/design-system/patterns';
import { statusInfo } from '@manspick/domain';
import { api } from '@manspick/web/client';
import { dateTime } from '@manspick/web/format';
import styles from './shoot-detail.module.css';
import operations from './operations.module.css';

const previewCount = 3;

function HistoryList({ entries }: { entries: TimelineDTO[] }) {
  return (
    <ol className={operations.timeline}>
      {entries.map((entry) => {
        const label = entry.to && entry.to !== entry.from ? statusInfo(entry.to).label : null;
        const reason = entry.reason.replace(/\s/g, '');
        const repeatsStatus =
          label &&
          (reason.includes(label.replace(/\s/g, '')) ||
            (entry.to === 'survey_submitted' && reason.includes('설문제출')));
        return (
          <li key={entry.id}>
            <div className={operations.eventTitle}>
              <strong>{entry.reason}</strong>
              {label && !repeatsStatus && <Badge>{label}</Badge>}
            </div>
            <p>
              {entry.actorName} ·{' '}
              <time dateTime={entry.createdAt}>{dateTime(entry.createdAt)}</time>
            </p>
          </li>
        );
      })}
    </ol>
  );
}

export function ShootTimeline({ shoot }: { shoot: ShootDetail }) {
  return (
    <TimelineEntries
      key={JSON.stringify([shoot.id, shoot.timeline[0]?.id, shoot.timelineNextCursor])}
      shoot={shoot}
    />
  );
}

function TimelineEntries({ shoot }: { shoot: ShootDetail }) {
  const [open, setOpen] = useState(false);
  const [older, setOlder] = useState<ShootTimelinePageDTO>({
    items: [],
    nextCursor: shoot.timelineNextCursor,
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function loadMore() {
    if (loading || !older.nextCursor) return;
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
    } finally {
      setLoading(false);
    }
  }

  function showHistory() {
    setOpen(true);
    if (!older.items.length) void loadMore();
  }

  return (
    <Panel className={styles.summaryPanel} aria-label="변경 기록">
      <h3 className={styles.panelTitle}>
        <Icon name="clock" size={18} />
        변경 기록
      </h3>
      {shoot.timeline.length ? (
        <HistoryList entries={shoot.timeline.slice(0, previewCount)} />
      ) : (
        <p className={operations.hint}>아직 변경 기록이 없습니다.</p>
      )}
      {(shoot.timeline.length > previewCount || shoot.timelineNextCursor) && (
        <Button size="sm" variant="secondary" aria-haspopup="dialog" onClick={showHistory}>
          변경 기록 더보기
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen} title="전체 변경 기록">
        {open && (
          <div
            className={operations.historyScroll}
            role="region"
            aria-label="전체 변경 기록 목록"
            tabIndex={0}
          >
            <HistoryList entries={[...shoot.timeline, ...older.items]} />
            {error && <Notice tone="error">{error}</Notice>}
            {older.nextCursor && (
              <Button size="sm" variant="secondary" loading={loading} onClick={loadMore}>
                {error ? '변경 기록 다시 불러오기' : '이전 기록 더 불러오기'}
              </Button>
            )}
          </div>
        )}
      </Dialog>
    </Panel>
  );
}
