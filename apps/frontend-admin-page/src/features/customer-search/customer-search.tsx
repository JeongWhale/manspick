// 고객을 검색하고 고객별 상세 주소로 이동하며 검색에 맞는 촬영을 선택합니다.
'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import type { CustomerListPageDTO } from '@manspick/contracts';
import { Button, EmptyState, Loading, Notice, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { SelectField, TextField } from '@manspick/design-system/patterns';
import { koreaDate } from '@manspick/domain';
import { api } from '@manspick/web/client';
import { dateTime } from '@manspick/web/format';
import { customerHref } from '../workspace/model';
import { PageHeading } from '../workspace/page-heading';
import styles from './customer-search.module.css';

type Packages = NonNullable<CustomerListPageDTO['packages']>;

export function CustomerSearch() {
  const [search, setSearch] = useState('');
  const [packageId, setPackageId] = useState('');
  const [shootDate, setShootDate] = useState('');
  const [packages, setPackages] = useState<Packages>();
  const searchId = useId();
  const filtered = Boolean(search.trim() || packageId || shootDate);
  const params = new URLSearchParams({ limit: '20' });
  if (search.trim()) params.set('q', search.trim());
  if (packageId) params.set('packageId', packageId);
  if (shootDate) params.set('shootDate', shootDate);
  const query = params.toString();

  function resetFilters() {
    setSearch('');
    setPackageId('');
    setShootDate('');
    document.getElementById(searchId)?.focus();
  }

  return (
    <>
      <div role="search" aria-label="고객 검색 조건" className={styles.searchArea}>
        <div className={styles.searchHeader}>
          <PageHeading title="고객 검색" />
          {filtered && (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              검색 조건 초기화
            </Button>
          )}
        </div>
        <div className={styles.filters}>
          <div className={styles.lookup}>
            <TextField
              id={searchId}
              type="search"
              label="이름 또는 전화번호 뒤 4자리"
              placeholder="예: 김민준 또는 1234"
              className={styles.control}
              value={search}
              onValueChange={setSearch}
            />
            <Icon name="search" size={18} className={styles.searchIcon} />
          </div>
          <SelectField
            label="패키지"
            className={styles.control}
            value={packageId}
            onValueChange={setPackageId}
            options={[
              { value: '', label: '전체 패키지' },
              ...(packages ?? []).map((item) => ({ value: item.id, label: item.name })),
            ]}
          />
          <TextField
            label="촬영 날짜"
            type="date"
            className={styles.control}
            value={shootDate}
            onValueChange={setShootDate}
          />
        </div>
      </div>
      <SearchResults
        key={query}
        query={query}
        filtered={filtered}
        needPackages={!packages}
        onPackages={setPackages}
      />
    </>
  );
}

function SearchResults({
  query,
  filtered,
  needPackages,
  onPackages,
}: {
  query: string;
  filtered: boolean;
  needPackages: boolean;
  onPackages: (packages: Packages) => void;
}) {
  const [request, setRequest] = useState({ cursor: '', includePackages: needPackages });
  const [page, setPage] = useState<CustomerListPageDTO>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams(query);
    if (request.cursor) params.set('cursor', request.cursor);
    if (request.includePackages) params.set('includePackages', 'true');
    const load = async () => {
      try {
        const next = await api<CustomerListPageDTO>(`/customers?${params}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (next.packages) onPackages(next.packages);
        setPage((previous) =>
          request.cursor && previous
            ? { ...next, customers: [...previous.customers, ...next.customers] }
            : next,
        );
      } catch (cause) {
        if (!controller.signal.aborted) setError((cause as Error).message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    // 이름을 입력하는 동안 연속으로 보내는 첫 페이지 요청을 줄입니다.
    const timer = window.setTimeout(load, params.has('q') && !request.cursor ? 180 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, request, onPackages]);

  function loadPage(cursor: string) {
    setLoading(true);
    setError('');
    setRequest({ cursor, includePackages: needPackages });
  }

  const nextCursor = page?.nextCursor;
  return (
    <Panel className={styles.results} aria-labelledby="customer-search-results">
      <header className={styles.listHeader}>
        <h2 id="customer-search-results">{filtered ? '검색 결과' : '최근 가입순'}</h2>
        <span aria-live="polite">{page && `${page.customers.length}명 표시`}</span>
      </header>
      {page &&
        (page.customers.length ? (
          <div>
            <div className={styles.columns} aria-hidden="true">
              <span>고객</span>
              <span>패키지</span>
              <span>촬영 일정</span>
              <span>가입일</span>
            </div>
            <ul className={styles.list}>
              {page.customers.map((customer) => (
                <li key={customer.id}>
                  <CustomerRow customer={customer} filtered={filtered} />
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <EmptyState title={filtered ? '검색 결과가 없습니다' : '등록된 고객이 없습니다'} />
        ))}
      {loading && !page && <Loading />}
      {error && <Notice tone="error">{error}</Notice>}
      {error ? (
        <Button variant="secondary" size="sm" onClick={() => loadPage(request.cursor)}>
          다시 불러오기
        </Button>
      ) : nextCursor ? (
        <Button
          variant="secondary"
          size="sm"
          loading={loading}
          onClick={() => loadPage(nextCursor)}
        >
          더 보기
        </Button>
      ) : null}
    </Panel>
  );
}

function CustomerRow({
  customer,
  filtered,
}: {
  customer: CustomerListPageDTO['customers'][number];
  filtered: boolean;
}) {
  const { name, phone, joinedAt, shoot } = customer;
  return (
    <Link
      href={customerHref(customer.id, filtered ? shoot?.id : undefined)}
      prefetch={false}
      className={styles.row}
    >
      <span className={styles.identity}>
        <strong>{name}</strong>
        <span className={styles.phone}>{phone}</span>
      </span>
      <span className={styles.packageName} data-booked={Boolean(shoot)}>
        {shoot?.packageName ?? '예약 내역 없음'}
      </span>
      <span className={styles.schedule}>
        {shoot?.startsAt ? (
          <time dateTime={shoot.startsAt}>{dateTime(shoot.startsAt, 'compact')}</time>
        ) : shoot ? (
          '일정 미정'
        ) : (
          ''
        )}
      </span>
      <span className={styles.detail} aria-hidden="true">
        <span>상세</span>
        <Icon name="arrow" size={16} />
      </span>
      {joinedAt && (
        <span className={styles.joined}>
          <span className={styles.joinedLabel}>가입일 </span>
          <time dateTime={joinedAt}>{koreaDate(new Date(joinedAt))}</time>
        </span>
      )}
    </Link>
  );
}
