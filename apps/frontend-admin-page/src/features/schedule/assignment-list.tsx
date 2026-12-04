// 배정 사유와 대기 시간을 표시하고 예약별 후보 비교를 펼칩니다.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { ScheduleDTO } from '@manspick/contracts';
import { Badge, EmptyState } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { dateTime } from '@manspick/web/format';
import { BoardStageBadge } from '../board/board-stage-badge';
import { shootHref } from '../workspace/model';
import styles from './schedule.module.css';

type Assignment =
  ScheduleDTO['attentionAssignments'][number] | ScheduleDTO['recentAssignments'][number];

function waitingTime(since: string, now: number) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  if (minutes < 1) return '1분 미만 대기';
  if (minutes < 60) return `${minutes}분 대기`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 대기`;
  return `${Math.floor(hours / 24)}일 대기`;
}

export function AssignmentList({
  shoots,
  empty,
  selected,
  onSelect,
}: {
  shoots: Assignment[];
  empty: string;
  selected?: string;
  onSelect: (id: string) => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const showWait = shoots.length > 0 && 'waitingSince' in shoots[0];
  useEffect(() => {
    if (!showWait) return;
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [showWait]);

  if (!shoots.length) return <EmptyState title={empty} />;
  return (
    <div className={styles.assignments}>
      {shoots.map((shoot) => {
        const expanded = selected === shoot.id;
        return (
          <article key={shoot.id} data-active={expanded}>
            <div>
              <Link href={shootHref(shoot.id)} className={styles.customerLink}>
                {shoot.customerName}
                <Icon name="chevron" size={12} />
              </Link>
              {'reason' in shoot ? (
                <Badge tone={shoot.reason === 'options_expired' ? 'amber' : 'blue'}>
                  {shoot.reason === 'options_expired' ? '희망 일정 만료' : '설문 제출 후 미확정'}
                </Badge>
              ) : (
                <BoardStageBadge stage={shoot.boardStage ?? null} />
              )}
            </div>
            <strong>{shoot.packageName}</strong>
            {'waitingSince' in shoot ? (
              <time dateTime={shoot.waitingSince} title={dateTime(shoot.waitingSince)}>
                {waitingTime(shoot.waitingSince, now)}
              </time>
            ) : (
              <span>
                {dateTime(shoot.startsAt, 'compact')} · {shoot.statusLabel}
              </span>
            )}
            <button
              className={styles.pickAssignment}
              type="button"
              aria-label={`${shoot.customerName} 배정 후보 ${expanded ? '접기' : '비교'}`}
              aria-expanded={expanded}
              aria-controls={expanded ? 'selected-assignment' : undefined}
              onClick={() => onSelect(shoot.id)}
            >
              후보 {expanded ? '접기' : '비교'}
            </button>
          </article>
        );
      })}
    </div>
  );
}
