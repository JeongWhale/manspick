// 진행 보드의 촬영을 검색·필터링하고 단계별 카드로 표시합니다.
import { useEffect, useId, useState } from 'react';
import { datePlusDays, koreaDate } from '@manspick/domain';
import type { ShootBoardDTO } from '@manspick/contracts';
import { Button, Loading, Notice } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { TextField } from '@manspick/design-system/patterns';
import { api } from '@manspick/web/client';
import { PageHeading } from '../workspace/page-heading';
import { KanbanBoard } from './kanban-board';
import { ManualRegistration } from './manual-registration';
import styles from './customer-board.module.css';

const defaultBoardFilters = {
  search: '',
  packageId: 'all',
  addonId: '',
  director: 'all',
  scope: 'all',
  pending: false,
  requests: false,
};

type BoardFilters = typeof defaultBoardFilters;

export function CustomerBoard({
  requestsOnly = false,
  fixture,
}: {
  requestsOnly?: boolean;
  fixture?: boolean;
}) {
  const [today, setToday] = useState(() => koreaDate());
  useEffect(() => {
    const update = () => setToday(koreaDate());
    const midnight = Date.parse(datePlusDays(today, 1) + 'T00:00:00+09:00');
    const timer = window.setTimeout(update, Math.max(0, midnight - Date.now()));
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [today]);
  const [filters, setFilters] = useState(defaultBoardFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const refreshFixture = fixture ? () => setRevision((value) => value + 1) : undefined;
  const [result, setResult] = useState<{
    requestKey: string;
    board?: ShootBoardDTO;
    error?: string;
  }>();
  const [lastBoard, setLastBoard] = useState<ShootBoardDTO>();
  const requestsSelected = filters.requests || requestsOnly;
  const query = new URLSearchParams({
    kanban: String(!filters.pending && !requestsSelected),
    search: filters.search,
    packageId: filters.packageId,
    addonId: filters.addonId,
    director: filters.director,
    scope: filters.scope,
    pending: String(filters.pending),
    requests: String(requestsSelected),
    page: String(page),
  }).toString();
  const requestKey = `${query}:${today}:${revision}`;
  useEffect(() => {
    const controller = new AbortController();
    const delay = setTimeout(() => {
      api<ShootBoardDTO>(`/shoots/board?${query}`, { signal: controller.signal })
        .then((board) => {
          if (!controller.signal.aborted) {
            setResult({ requestKey, board });
            setLastBoard(board);
          }
        })
        .catch((cause: unknown) => {
          if (!controller.signal.aborted)
            setResult({ requestKey, error: (cause as Error).message });
        });
    }, 150);
    return () => {
      clearTimeout(delay);
      controller.abort();
    };
  }, [query, requestKey]);

  const current = result?.requestKey === requestKey ? result : undefined;
  const board = current?.board;
  const counts = lastBoard?.counts;
  const facets = lastBoard?.facets;
  const totalPages = board ? Math.max(1, Math.ceil(board.totalMatches / board.pageSize)) : 1;
  const set = <K extends keyof BoardFilters>(field: K, value: BoardFilters[K]) => {
    setPage(1);
    setFilters((current) => ({ ...current, [field]: value }));
  };

  return (
    <div className={styles.screen}>
      <PageHeading
        title={requestsOnly ? '고객 요청함' : '진행 보드'}
        actions={
          <>
            {refreshFixture && (
              <Button variant="secondary" onClick={refreshFixture}>
                새로고침
              </Button>
            )}
            {!fixture && (
              <ManualRegistration
                onCreated={async () => {
                  setPage(1);
                  setRevision((value) => value + 1);
                }}
              />
            )}
          </>
        }
      />
      <div className={styles.toolbar}>
        <Button
          variant="ghost"
          size="sm"
          fullWidth
          className={styles.filterToggle}
          aria-expanded={filtersOpen}
          aria-controls={filtersId}
          trailingIcon={<Icon name="solar/alt-arrow-down-linear" size={16} />}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          검색 및 필터
        </Button>
        <div id={filtersId} className={styles.filterOptions} data-open={filtersOpen}>
          <TextField
            className={styles.search}
            label="고객 검색"
            type="search"
            placeholder="이름 · 전화번호 뒤 4자리 검색"
            value={filters.search}
            onValueChange={(value) => set('search', value)}
          />
          <div className={styles.filterChips}>
            <div className={styles.filterGroup} role="group" aria-label="촬영 기간">
              {(
                [
                  ['all', '전체'],
                  ['today', '오늘 촬영'],
                  ['week', '이번 주'],
                ] as const
              ).map(([value, label]) => (
                <button
                  type="button"
                  className={styles.pill}
                  data-active={filters.scope === value}
                  aria-pressed={filters.scope === value}
                  key={value}
                  onClick={() => set('scope', filters.scope === value ? 'all' : value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div
              className={`${styles.filterGroup} ${styles.productFilters}`}
              role="group"
              aria-label="담당 및 상품"
            >
              {([['director', '디렉터', facets?.directors ?? []]] as const).map(
                ([field, label, values]) => (
                  <select
                    className={styles.pill}
                    key={field}
                    aria-label={label}
                    value={filters[field]}
                    onChange={(event) => set(field, event.target.value)}
                  >
                    <option value="all">{label}: 전체</option>
                    {values.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                ),
              )}
              <select
                className={styles.pill}
                aria-label="패키지"
                value={filters.packageId}
                onChange={(event) => set('packageId', event.target.value)}
              >
                <option value="all">패키지: 전체</option>
                {facets?.packages.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                className={styles.pill}
                aria-label="부가서비스"
                value={filters.addonId}
                onChange={(event) => set('addonId', event.target.value)}
              >
                <option value="">부가서비스: 전체</option>
                {facets?.addons.map((addon) => (
                  <option key={addon.id} value={addon.id}>
                    {addon.name}
                  </option>
                ))}
              </select>
            </div>
            <div
              className={`${styles.filterGroup} ${styles.statusFilters}`}
              role="group"
              aria-label="안내 및 요청"
            >
              <button
                type="button"
                className={styles.pill}
                data-active={filters.pending}
                aria-pressed={filters.pending}
                onClick={() => set('pending', !filters.pending)}
              >
                고객 안내 발송 확인 필요
              </button>
              <button
                type="button"
                className={`${styles.pill} ${styles.requestPill}`}
                aria-pressed={requestsSelected}
                disabled={requestsOnly}
                onClick={() => set('requests', !filters.requests)}
              >
                {requestsSelected ? (
                  <Icon name="solar/check-circle-bold" size={14} />
                ) : (
                  <i aria-hidden="true" />
                )}
                요청 있음 {counts?.requests ?? '–'}
              </button>
              {JSON.stringify(filters) !== JSON.stringify(defaultBoardFilters) && (
                <button
                  type="button"
                  className={styles.reset}
                  onClick={() => {
                    setPage(1);
                    setFilters(defaultBoardFilters);
                  }}
                >
                  초기화
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      {filters.pending && (
        <Notice>
          예약 접수, 입금 확인 등 고객 안내의 발송 완료 기록이 없는 촬영을 표시합니다.
        </Notice>
      )}
      {current?.error ? (
        <Notice tone="error">
          {current.error}
          <Button variant="ghost" size="sm" onClick={() => setRevision((value) => value + 1)}>
            다시 불러오기
          </Button>
        </Notice>
      ) : !board ? (
        <Loading />
      ) : (
        <>
          <KanbanBoard
            today={today}
            onRefresh={() => setRevision((value) => value + 1)}
            shoots={board.shoots}
            matchesByStage={board.matchesByStage}
            showPendingNotifications={filters.pending}
            refreshFixture={refreshFixture}
          />
          <nav className={styles.pagination} aria-label="촬영 보드 페이지">
            <Button
              size="sm"
              variant="secondary"
              disabled={board.page <= 1}
              onClick={() => setPage(board.page - 1)}
            >
              이전
            </Button>
            <span aria-live="polite">
              검색 결과 {board.totalMatches}건 · 페이지당 {board.pageSize}건 · {board.page}/
              {totalPages} 페이지
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={board.page >= totalPages}
              onClick={() => setPage(board.page + 1)}
            >
              다음
            </Button>
          </nav>
        </>
      )}
    </div>
  );
}
