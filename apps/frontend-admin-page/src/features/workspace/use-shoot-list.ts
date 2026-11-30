// 촬영 목록이 필요한 화면만 조회하고 조회 실패를 화면 안에서 다시 시도합니다.
import { useDeferredValue, useEffect, useState } from 'react';
import type { ShootListGroup, ShootListPageDTO } from '@manspick/contracts';
import { api } from '@manspick/web/client';

export function useShootList(key: string | undefined, group?: ShootListGroup) {
  const [searchState, setSearchState] = useState<{ key?: string; value: string }>();
  const search = searchState?.key === key ? (searchState?.value ?? '') : '';
  const deferredSearch = useDeferredValue(searchState);
  const query = deferredSearch?.key === key ? (deferredSearch?.value.trim() ?? '') : '';
  const filter = JSON.stringify([key, group, query]);
  const [pages, setPages] = useState<{ filter: string; cursors: string[] }>();
  const cursors = pages?.filter === filter ? pages.cursors : [];
  const params = new URLSearchParams({ limit: '25', mine: 'true' });
  if (query) params.set('q', query);
  if (group) params.set('group', group);
  const cursor = cursors.at(-1);
  if (cursor) params.set('cursor', cursor);
  const path = `/shoots?${params}`;
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    path: string;
    revision: number;
    page?: ShootListPageDTO;
    error?: string;
  }>();

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    api<ShootListPageDTO>(path, { signal: controller.signal })
      .then((page) => {
        if (!controller.signal.aborted) setResult({ key, path, revision, page });
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setResult({ key, path, revision, error: (cause as Error).message });
      });
    return () => controller.abort();
  }, [key, path, revision]);

  const current =
    key && result?.key === key && result.path === path && result.revision === revision
      ? result
      : undefined;
  const next = current?.page?.nextCursor;
  return {
    search,
    setSearch: (value: string) => setSearchState({ key, value }),
    page: cursors.length + 1,
    previous: cursor ? () => setPages({ filter, cursors: cursors.slice(0, -1) }) : undefined,
    next: next ? () => setPages({ filter, cursors: [...cursors, next] }) : undefined,
    shoots: current?.page?.shoots,
    groupCounts: current?.page?.groupCounts,
    error: current?.error,
    retry: () => setRevision((value) => value + 1),
  };
}
