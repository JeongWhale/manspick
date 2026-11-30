// 디렉터에게 실제 배정된 고객을 오늘 촬영과 준비 상태별로 보여줍니다.
import Link from 'next/link';
import { useState } from 'react';
import { STAGE_LABELS } from '@manspick/domain';
import {
  Button,
  EmptyState,
  Loading,
  Notice,
  Panel,
  StageBadge,
} from '@manspick/design-system/components';
import { RadioPills } from '@manspick/design-system/patterns';
import { Icon } from '@manspick/design-system/icons';
import { dateTime } from '@manspick/web/format';
import type { ShootListGroup } from '@manspick/contracts';
import { ShootListControls } from '../workspace/shoot-list-controls';
import { FixtureAssignment } from '../workspace/fixture-assignment';
import { useShootList } from '../workspace/use-shoot-list';
import { shootHref, type View } from '../workspace/model';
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
  const filter = today ? 'today' : group;
  const list = useShootList(actorId, filter);
  const groups = [
    { id: 'all', label: '전체' },
    { id: 'today', label: '오늘 촬영' },
    { id: 'week', label: '이번 주' },
    { id: 'preparation', label: '준비 필요' },
    { id: 'complete', label: '촬영 완료' },
  ] as const;
  const todo = list.groupCounts?.preparation ?? 0;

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
      <Panel className={styles.filterPanel} aria-label="담당 촬영 조회 조건">
        <div className={styles.searchControls}>
          <ShootListControls list={list} />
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
      </Panel>
      {todo > 0 && !fixture && (
        <Notice tone="warning" className={styles.todo}>
          <Icon name="calendar" size={18} />
          <strong>할 일 {todo}건</strong>
          <span>일정 확정 · 촬영 준비</span>
        </Notice>
      )}
      {!list.shoots && !list.error && <Loading />}
      {Boolean(list.shoots?.length) && (
        <div className={styles.cards}>
          {list.shoots?.map((shoot) => {
            const card = (
              <>
                <div className={styles.cardTop}>
                  <span className={styles.shootDate}>
                    <Icon name="clock" size={14} />
                    {shoot.startsAt ? dateTime(shoot.startsAt) : '촬영 일정 확정 전'}
                  </span>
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
                {(shoot.statusLabel || (shoot.stage <= 5 && shoot.nextAction)) && (
                  <p>
                    {shoot.statusLabel}
                    {shoot.stage <= 5 && shoot.nextAction && (
                      <span>
                        {shoot.statusLabel && ' · '}
                        {shoot.nextAction}
                      </span>
                    )}
                  </p>
                )}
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
        </div>
      )}
      {list.shoots?.length === 0 && <EmptyState title="해당하는 고객이 없습니다" />}
    </div>
  );
}
