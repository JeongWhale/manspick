// 서버가 정렬한 담당 예약을 업무별로 묶고 각 묶음의 정렬 기준을 표시합니다.
import Link from 'next/link';
import type { ShootSummary } from '@manspick/contracts';
import { Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { dateTime } from '@manspick/web/format';
import { BoardStageBadge } from '../board/board-stage-badge';
import { FixtureAssignment } from '../workspace/fixture-assignment';
import { shootHref } from '../workspace/model';
import styles from './director.module.css';

const priorities = [
  { key: 'today', title: '오늘 촬영', order: '이른 시간순' },
  { key: 'confirm', title: '일정 확정 대기', order: '접수 오래된 순' },
  { key: 'scheduled', title: '예정·진행 중인 촬영', order: '촬영일 빠른 순' },
  { key: 'followUp', title: '촬영 후 할 일', order: '촬영일 오래된 순' },
  { key: 'complete', title: '완료된 예약', order: '최근 촬영순' },
  { key: 'other', title: '단계 외 예약', order: '접수 오래된 순' },
] as const satisfies readonly {
  key: NonNullable<ShootSummary['schedulePriority']>;
  title: string;
  order: string;
}[];

function BookingRow({
  shoot,
  byReceipt,
  fixture,
  refresh,
}: {
  shoot: ShootSummary;
  byReceipt: boolean;
  fixture: boolean;
  refresh: () => void;
}) {
  const date = byReceipt ? shoot.createdAt : shoot.startsAt;
  const content = (
    <>
      <div className={styles.dateCell}>
        <span>{byReceipt ? '예약 접수' : '촬영 일시'}</span>
        {date ? (
          <time dateTime={date}>{dateTime(date, 'compact')}</time>
        ) : (
          <strong>일시 미등록</strong>
        )}
        {byReceipt && shoot.startsAt && <span>촬영 {dateTime(shoot.startsAt, 'compact')}</span>}
      </div>
      <div className={styles.personCell}>
        <strong>{shoot.customerName}</strong>
        <span>{shoot.packageName}</span>
      </div>
      <div className={styles.progressCell}>
        <BoardStageBadge stage={shoot.boardStage ?? null} />
        {shoot.statusLabel && <span>{shoot.statusLabel}</span>}
        {shoot.nextAction && shoot.nextAction !== shoot.statusLabel && (
          <strong>{shoot.nextAction}</strong>
        )}
      </div>
      {!fixture && <Icon className={styles.detailIcon} name="chevron" size={16} />}
    </>
  );
  return (
    <li>
      {fixture ? (
        <>
          <div className={styles.bookingRow}>{content}</div>
          <FixtureAssignment shoot={shoot} director refresh={refresh} />
        </>
      ) : (
        <Link className={styles.bookingRow} href={shootHref(shoot.id, 'manage')}>
          {content}
        </Link>
      )}
    </li>
  );
}

export function ScheduleAgenda({
  shoots,
  fixture,
  refresh,
}: {
  shoots: ShootSummary[];
  fixture: boolean;
  refresh: () => void;
}) {
  return (
    <section className={styles.agenda} aria-labelledby="schedule-order">
      <h2 id="schedule-order" className={styles.agendaTitle}>
        업무 우선순위
      </h2>
      {priorities.map(({ key, title, order }) => {
        const items = shoots.filter((shoot) => (shoot.schedulePriority ?? 'other') === key);
        if (!items.length) return null;
        const byReceipt = key === 'confirm' || key === 'other';
        return (
          <Panel
            key={key}
            className={styles.agendaGroup}
            data-priority={key}
            aria-labelledby={'schedule-' + key}
          >
            <header className={styles.groupTitle}>
              <h3 id={'schedule-' + key}>{title}</h3>
              <span>{order}</span>
            </header>
            <ol className={styles.bookings}>
              {items.map((shoot) => (
                <BookingRow
                  key={shoot.id}
                  shoot={shoot}
                  byReceipt={byReceipt}
                  fixture={fixture}
                  refresh={refresh}
                />
              ))}
            </ol>
          </Panel>
        );
      })}
    </section>
  );
}
