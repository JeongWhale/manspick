// 디렉터에게 실제 배정된 고객을 오늘 촬영과 준비 상태별로 보여줍니다.
import Link from 'next/link';
import { STAGE_LABELS } from '@manspick/domain';
import { Button, EmptyState, Loading, StageBadge } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { dateTime } from '@manspick/web/format';
import type { ShootListGroup } from '@manspick/contracts';
import { ShootListControls } from '../workspace/shoot-list-controls';
import { FixtureAssignment } from '../workspace/fixture-assignment';
import type { useShootList } from '../workspace/use-shoot-list';
import { shootHref } from '../workspace/model';
import { MobileHeader } from './mobile-header';
import styles from './director.module.css';

export function MyCustomers({
  list,
  filter,
  setFilter,
  name,
  todayOnly = false,
  fixture = false,
}: {
  list: ReturnType<typeof useShootList>;
  filter: ShootListGroup;
  setFilter: (group: ShootListGroup) => void;
  name: string;
  todayOnly?: boolean;
  fixture?: boolean;
}) {
  const groups = [
    { id: 'today', label: '오늘 촬영' },
    { id: 'week', label: '이번 주' },
    { id: 'preparation', label: '준비 필요' },
    { id: 'complete', label: '촬영 완료' },
  ] as const;
  const todo = list.groupCounts?.preparation ?? 0;
  return (
    <div className={styles.mobile}>
      <MobileHeader
        title={`${todayOnly ? '오늘 촬영' : '내 고객'} · ${name}`}
        subtitle={fixture ? '가상 예약 배정' : undefined}
      />
      <ShootListControls list={list} />
      {fixture && (
        <Button size="sm" variant="secondary" onClick={list.retry}>
          새로고침
        </Button>
      )}
      <div className={styles.filters}>
        {groups.map((g) => (
          <button
            type="button"
            key={g.id}
            data-active={filter === g.id}
            onClick={() => setFilter(filter === g.id ? 'all' : g.id)}
          >
            {g.label}
            {g.id !== 'complete' && list.groupCounts && ` ${list.groupCounts[g.id]}`}
          </button>
        ))}
      </div>
      {todo > 0 && !fixture && (
        <div className={styles.todo}>
          <Icon name="chat" size={18} />할 일 {todo}건 — 일정 확정 · 촬영 준비
        </div>
      )}
      <div className={styles.customerList}>
        {!list.shoots && !list.error && <Loading />}
        {list.shoots?.map((shoot) => {
          const card = (
            <>
              <div className={styles.cardTop}>
                <span>{shoot.startsAt ? dateTime(shoot.startsAt) : '촬영 일정 확정 전'}</span>
                <StageBadge
                  stage={Math.max(1, shoot.stage) as 1 | 2 | 3 | 4 | 5 | 6 | 7}
                  label={STAGE_LABELS[Math.max(0, shoot.stage - 1)]!}
                />
              </div>
              <div className={styles.customerName}>
                <strong>{shoot.customerName}</strong>
                <span>{shoot.packageName}</span>
                {!fixture && <Icon name="chevron" size={16} />}
              </div>
              <p>
                {shoot.statusLabel}
                {shoot.stage <= 5 && <span> · {shoot.nextAction}</span>}
              </p>
            </>
          );
          return fixture ? (
            <article key={shoot.id} className={styles.customerCard}>
              {card}
              <FixtureAssignment shoot={shoot} director refresh={list.retry} />
            </article>
          ) : (
            <Link
              className={styles.customerCard}
              href={shootHref(shoot.id, 'manage')}
              key={shoot.id}
              data-attention={shoot.stage === 4 || undefined}
            >
              {card}
            </Link>
          );
        })}
        {list.shoots?.length === 0 && <EmptyState title="해당하는 고객이 없습니다" />}
      </div>
    </div>
  );
}
