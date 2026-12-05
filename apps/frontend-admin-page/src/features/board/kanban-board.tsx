// 촬영을 여섯 단계로 나누고 고객별 설문 입력 여부를 표시합니다.
import { BOARD_STAGE_LABELS, koreaDate } from '@manspick/domain';
import { KanbanCard } from '@manspick/design-system/components';
import type { ShootBoardDTO, ShootBoardRowDTO } from '@manspick/contracts';
import { dateTime } from '@manspick/web/format';
import { FixtureAssignment } from '../workspace/fixture-assignment';
import { shootHref } from '../workspace/model';
import { BoardCustomerCard } from './board-customer-card';
import { BoardStageBadge } from './board-stage-badge';
import styles from './customer-board.module.css';

const boardStages = [null, 1, 2, 3, 4, 5, 6] as const;

function scheduleClass({ boardStage, startsAt }: ShootBoardRowDTO, today: string) {
  if (boardStage !== null && boardStage >= 4) return undefined;
  if (!startsAt) return styles.incomplete;
  if (boardStage === 2 || boardStage === 3) return styles.confirmedSchedule;
  return koreaDate(new Date(startsAt)) >= today ? styles.complete : undefined;
}

export function KanbanBoard({
  shoots,
  matchesByStage,
  today,
  onRefresh,
  showPendingNotifications = false,
  refreshFixture,
}: Pick<ShootBoardDTO, 'shoots' | 'matchesByStage'> & {
  today: string;
  onRefresh: () => void;
  showPendingNotifications?: boolean;
  refreshFixture?: () => void;
}) {
  const [, month, day] = today.split('-');
  return (
    <div className={styles.kanban} role="region" aria-label="6단계 촬영 보드" tabIndex={0}>
      {boardStages.map((stage) => {
        const items = shoots.filter((shoot) => shoot.boardStage === stage);
        if (stage === null && !items.length) return null;
        const label = stage === null ? '단계 외 촬영' : BOARD_STAGE_LABELS[stage - 1];
        const [title, timing] = label.split(' (');
        const count = stage === null ? items.length : (matchesByStage[stage - 1] ?? items.length);
        return (
          <section
            className={styles.column}
            data-stage={stage ?? undefined}
            key={label}
            aria-label={stage === null ? label : `${label} 검색 결과 ${count}건`}
          >
            <header className={styles.columnHeader}>
              <div className={styles.stageHeading}>
                <h3>
                  {stage === null ? (
                    title
                  ) : (
                    <BoardStageBadge stage={stage} className={styles.stage} />
                  )}
                </h3>
                {stage === 3 ? (
                  <small>
                    <time dateTime={today}>
                      {Number(month)}월 {Number(day)}일
                    </time>
                  </small>
                ) : (
                  timing && <small>{timing.slice(0, -1)}</small>
                )}
              </div>
              <span>{stage === null ? `이 페이지 ${count}건` : count}</span>
            </header>
            <div className={styles.cards}>
              {items.map((shoot) => {
                const overdue =
                  stage === 2 && !!shoot.startsAt && koreaDate(new Date(shoot.startsAt)) < today;
                const card = (
                  <BoardCustomerCard
                    key={shoot.id}
                    shoot={shoot}
                    overdue={overdue}
                    onRefresh={refreshFixture ? undefined : onRefresh}
                  >
                    <KanbanCard
                      href={refreshFixture ? undefined : shootHref(shoot)}
                      title={shoot.customerName}
                      packageLabel={shoot.packageName}
                      status={
                        <>
                          {stage === null && shoot.statusLabel}
                          {overdue && (
                            <span className={styles.pendingNotice}>촬영 완료 확인 필요</span>
                          )}
                          {showPendingNotifications && shoot.pendingNotifications > 0 && (
                            <span className={styles.pendingNotice}>
                              고객 안내 발송 미확인 {shoot.pendingNotifications}건
                            </span>
                          )}
                        </>
                      }
                      surveyLabel={
                        stage !== null &&
                        stage <= 3 && (
                          <span
                            className={shoot.profileSubmitted ? styles.complete : styles.incomplete}
                          >
                            {shoot.profileSubmitted ? '설문 완료' : '설문 미완료'}
                          </span>
                        )
                      }
                      dateLabel={
                        <span className={scheduleClass(shoot, today)}>
                          {dateTime(shoot.startsAt, 'compact')}
                        </span>
                      }
                      assignee={
                        shoot.startsAt && (
                          <span
                            className={styles.director}
                            data-state={
                              shoot.fixtureAssignment?.directorId &&
                              !shoot.fixtureAssignment.confirmedAt
                                ? 'pending'
                                : shoot.directorName
                                  ? 'assigned'
                                  : 'unassigned'
                            }
                          >
                            {shoot.directorName ?? '디렉터 미정'}
                          </span>
                        )
                      }
                      className={styles.card}
                    />
                  </BoardCustomerCard>
                );
                return refreshFixture ? (
                  <div key={shoot.id} className={styles.fixtureCard}>
                    {card}
                    <FixtureAssignment shoot={shoot} refresh={refreshFixture} />
                  </div>
                ) : (
                  card
                );
              })}
              {!items.length && (
                <p className={styles.emptyColumn}>
                  {count ? '이 페이지에 촬영이 없어요' : '조건에 맞는 촬영이 없어요'}
                </p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
