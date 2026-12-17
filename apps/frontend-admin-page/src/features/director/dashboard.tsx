// 디렉터 대시보드(Figma A2): 오늘·7일 담당 촬영 수, 다음 촬영, 준비할 일, 7일 안 촬영 목록을 한 화면에 보여줍니다.
import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import type { Actor, ShootSummary } from '@manspick/contracts';
import {
  Button,
  ButtonLink,
  EmptyState,
  Loading,
  Notice,
} from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { dateTime } from '@manspick/web/format';
import { BoardStageBadge } from '../board/board-stage-badge';
import { shootHref, viewHref, type View } from '../workspace/model';
import { useShootList } from '../workspace/use-shoot-list';
import styles from './dashboard.module.css';

/** "12/16 (수) 13:00" 형식을 날짜와 시각으로 나눕니다. */
function splitDateTime(value: string) {
  const text = dateTime(value, 'compact');
  const at = text.lastIndexOf(' ');
  return { date: text.slice(0, at), time: text.slice(at + 1) };
}

/** 지금부터 촬영까지 남은 시간을 짧게 표현합니다. */
function untilLabel(startsAt: string, now: number) {
  const minutes = Math.round((Date.parse(startsAt) - now) / 60_000);
  if (minutes <= 0) return '진행 중';
  if (minutes < 60) return `${minutes}분 후`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}시간 후`;
  return `${Math.round(hours / 24)}일 후`;
}

function subscribeToClock(notify: () => void) {
  const timer = window.setInterval(notify, 60_000);
  return () => window.clearInterval(timer);
}

/** 1분마다 바뀌는 현재 시각(분 단위)을 읽습니다. 서버 렌더에서는 0입니다. */
function useMinuteClock() {
  return useSyncExternalStore(
    subscribeToClock,
    () => Math.floor(Date.now() / 60_000) * 60_000,
    () => 0,
  );
}

function byStart(a: ShootSummary, b: ShootSummary) {
  return (a.startsAt ?? '').localeCompare(b.startsAt ?? '');
}

/** 다음 할 일이 남은 촬영인지 판단합니다(준비 단계이거나 고객 안내 발송 확인이 남은 경우). */
function needsAction(shoot: ShootSummary) {
  return shoot.pendingNotifications > 0 || shoot.boardStage === 1 || shoot.boardStage === 2;
}

function ShootRow({ shoot }: { shoot: ShootSummary }) {
  const when = shoot.startsAt ? splitDateTime(shoot.startsAt) : undefined;
  return (
    <li>
      <Link className={styles.row} href={shootHref(shoot)}>
        <span className={styles.when}>
          <strong>{when?.time ?? '미정'}</strong>
          <span>{when?.date ?? '일시 미등록'}</span>
        </span>
        <span className={styles.who}>
          <strong>{shoot.customerName}</strong>
          <span>
            {shoot.packageName}
            {shoot.phoneMasked && <span className={styles.phone}> · {shoot.phoneMasked}</span>}
          </span>
        </span>
        <span className={styles.stage}>
          <BoardStageBadge stage={shoot.boardStage ?? null} />
        </span>
        <span className={styles.next}>→ {shoot.nextAction || shoot.statusLabel}</span>
        <span className={styles.payment}>
          {shoot.paymentState === 'confirmed' ? '결제 완료' : '결제 확인 중'}
        </span>
        <Icon className={styles.arrow} name="solar/arrow-right-linear" size={18} />
      </Link>
    </li>
  );
}

export function DirectorDashboard({
  actor,
  onNavigate,
}: {
  actor: Actor;
  onNavigate: (view: View) => void;
}) {
  const week = useShootList(actor.id, 'week');
  const now = useMinuteClock();
  const counts = week.groupCounts;
  const shoots = week.shoots ? [...week.shoots].sort(byStart) : undefined;
  const upcoming = now
    ? shoots?.find((shoot) => shoot.startsAt && Date.parse(shoot.startsAt) > now - 2 * 60 * 60_000)
    : undefined;
  const todos = shoots?.filter(needsAction).slice(0, 5);
  const today = now ? splitDateTime(new Date(now).toISOString()).date : '';
  const stats = [
    { label: '오늘 촬영', value: counts?.today },
    { label: '7일 안 촬영', value: counts?.week },
    { label: '준비 필요', value: counts?.preparation },
    { label: '촬영 완료', value: counts?.complete },
  ];

  return (
    <div className={styles.dashboard}>
      <header className={styles.greeting}>
        <span>{today}</span>
        <h1>
          {actor.name} 디렉터님,
          <br />
          {counts ? `오늘 촬영 ${counts.today}건이 있어요` : '담당 촬영을 불러오고 있어요'}
        </h1>
      </header>
      {week.error && (
        <Notice tone="error">
          {week.error}
          <Button size="sm" variant="secondary" onClick={week.retry}>
            다시 불러오기
          </Button>
        </Notice>
      )}
      <section className={styles.stats} aria-label="담당 촬영 요약">
        {stats.map(({ label, value }) => (
          <div key={label} className={styles.stat}>
            <strong>{value ?? '–'}</strong>
            <span>{label}</span>
          </div>
        ))}
      </section>
      <section className={styles.nextShoot} aria-labelledby="next-shoot-title">
        {upcoming?.startsAt ? (
          <>
            <p className={styles.nextMeta}>
              <Icon name="clock" size={16} />
              <span id="next-shoot-title">다음 촬영 · {untilLabel(upcoming.startsAt, now)}</span>
            </p>
            <h2>
              <span>{splitDateTime(upcoming.startsAt).time}</span> {upcoming.customerName}
            </h2>
            <p className={styles.nextDetail}>
              {[upcoming.packageName, ...upcoming.addons.map((addon) => addon.name)].join(' + ')}
              {' · '}
              {splitDateTime(upcoming.startsAt).date}
            </p>
            <div className={styles.nextActions}>
              <ButtonLink href={shootHref(upcoming, 'field')} variant="primary" size="md">
                현장 체크리스트
              </ButtonLink>
              <ButtonLink href={shootHref(upcoming)} size="md">
                고객 정보
              </ButtonLink>
            </div>
          </>
        ) : (
          <p className={styles.nextMeta}>
            <Icon name="clock" size={16} />
            <span id="next-shoot-title">
              {shoots ? '7일 안에 예정된 담당 촬영이 없어요' : '다음 촬영을 확인하고 있어요'}
            </span>
          </p>
        )}
      </section>
      <section className={styles.todos} aria-labelledby="todo-title">
        <h2 id="todo-title">지금 할 일{todos ? ` · ${todos.length}` : ''}</h2>
        {todos && todos.length > 0 ? (
          <ul>
            {todos.map((shoot) => (
              <li key={shoot.id}>
                <Link className={styles.todo} href={shootHref(shoot, 'manage')}>
                  <span className={styles.todoCircle} aria-hidden="true" />
                  <span className={styles.todoCopy}>
                    <strong>
                      {shoot.customerName} · {shoot.nextAction || shoot.statusLabel}
                    </strong>
                    <span>
                      {shoot.startsAt ? dateTime(shoot.startsAt, 'compact') : '일시 미등록'}
                    </span>
                  </span>
                  <Icon name="chevron" size={18} />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          todos && <p className={styles.empty}>지금 처리할 준비 업무가 없어요.</p>
        )}
      </section>
      <section className={styles.week} aria-labelledby="week-title">
        <header>
          <h2 id="week-title">7일 안 담당 촬영{counts ? ` · ${counts.week}` : ''}</h2>
          <Link
            href={viewHref('my-schedule')}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
              event.preventDefault();
              onNavigate('my-schedule');
            }}
          >
            전체 보기
          </Link>
        </header>
        {!shoots && !week.error && <Loading />}
        {shoots && shoots.length > 0 && (
          <ol className={styles.rows}>
            {shoots.map((shoot) => (
              <ShootRow key={shoot.id} shoot={shoot} />
            ))}
          </ol>
        )}
        {shoots?.length === 0 && <EmptyState title="7일 안에 예정된 담당 촬영이 없습니다" />}
      </section>
    </div>
  );
}
