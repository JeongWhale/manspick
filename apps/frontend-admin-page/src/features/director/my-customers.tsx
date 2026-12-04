// 디렉터가 담당 예약을 이름과 업무 상태로 조회합니다.
import { useState } from 'react';
import { Button, EmptyState, Loading, Notice, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { RadioPills } from '@manspick/design-system/patterns';
import type { ShootListGroup } from '@manspick/contracts';
import { ShootListSearch, ShootListPagination } from '../workspace/shoot-list-controls';
import { useShootList } from '../workspace/use-shoot-list';
import type { View } from '../workspace/model';
import { ScheduleAgenda } from './schedule-agenda';
import styles from './director.module.css';

export function MyCustomers({
  actorId,
  today,
  onNavigate,
  fixture,
}: {
  actorId: string;
  today: boolean;
  onNavigate: (view: View) => void;
  fixture: boolean;
}) {
  const [group, setGroup] = useState<Exclude<ShootListGroup, 'today'>>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filter = today ? 'today' : group;
  const list = useShootList(actorId, filter);
  const groups = [
    { id: 'all', label: '전체' },
    { id: 'today', label: '오늘 촬영' },
    { id: 'week', label: '향후 7일' },
    { id: 'preparation', label: '준비 필요' },
    { id: 'complete', label: '촬영 완료' },
  ] as const;

  function selectGroup(next: string) {
    const match = groups.find((item) => item.id === next);
    if (!match) return;
    if (match.id === 'today') {
      onNavigate('today');
    } else {
      setGroup(match.id);
      if (today) onNavigate('my-schedule');
    }
  }

  return (
    <div className={styles.customerList}>
      {list.error && (
        <Notice tone="error">
          {list.error}
          <Button size="sm" variant="secondary" onClick={list.retry}>
            다시 불러오기
          </Button>
        </Notice>
      )}
      <Panel
        className={styles.filterPanel}
        aria-label="담당 촬영 조회 조건"
        data-open={filtersOpen}
      >
        <Button
          className={styles.filterToggle}
          size="md"
          variant="ghost"
          aria-expanded={filtersOpen}
          aria-controls="assigned-shoot-filters"
          onClick={() => setFiltersOpen((open) => !open)}
        >
          검색·필터
          <span className={styles.activeFilter}>
            {groups.find(({ id }) => id === filter)?.label}
            {list.search.trim() && ` · ${list.search.trim()}`}
          </span>
          <Icon name="chevron" size={16} />
        </Button>
        <div className={styles.filterFields} id="assigned-shoot-filters">
          <div className={styles.searchControls}>
            <ShootListSearch list={list} />
            {fixture && (
              <Button size="sm" variant="secondary" onClick={list.retry}>
                새로고침
              </Button>
            )}
          </div>
          <RadioPills
            label="촬영 필터"
            value={filter}
            onValueChange={selectGroup}
            options={groups.map(({ id, label }) => ({
              value: id,
              label:
                id !== 'all' && id !== 'complete' && list.groupCounts
                  ? `${label} ${list.groupCounts[id]}`
                  : label,
            }))}
          />
        </div>
      </Panel>
      {!list.shoots && !list.error && <Loading />}
      {list.shoots && list.shoots.length > 0 && (
        <ScheduleAgenda shoots={list.shoots} fixture={fixture} refresh={list.retry} />
      )}
      {list.shoots?.length === 0 && <EmptyState title="조회 조건에 맞는 담당 촬영이 없습니다" />}
      <ShootListPagination list={list} />
    </div>
  );
}
