// 직원이 열 수 있는 독립 지표 페이지입니다.
'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { LandingMetricsReportDTO, SessionDTO } from '@manspick/contracts';
import { api } from '@manspick/web/client';
import {
  AppBar,
  AppBarBrand,
  Button,
  Loading,
  Notice,
  Panel,
} from '@manspick/design-system/components';
import { RadioPills, SelectField } from '@manspick/design-system/patterns';
import { Icon } from '@manspick/design-system/icons';
import { developmentNotice } from '../../features/workspace/model';
import { LandingCharts } from './landing-charts';
import { PeriodCharts } from './period-charts';
import styles from './metrics.module.css';

const orderStages = [
  ['order_options', '상품 선택'],
  ['order_details', '기본 정보'],
  ['order_schedule', '희망 일정'],
  ['order_completed', '주문 완료'],
];

function percent(value: number, base: number) {
  return base ? `${((100 * value) / base).toFixed(1)}%` : '—';
}

function Funnel({ stages }: { stages: [string, number][] }) {
  return (
    <table>
      <thead>
        <tr>
          <th>단계</th>
          <th>도달</th>
          <th>이전 단계 이탈</th>
          <th>이탈률</th>
        </tr>
      </thead>
      <tbody>
        {stages.map(([name, value], i) => {
          const previous = stages[i - 1]?.[1];
          return (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{value}</td>
              <td>{previous != null ? Math.max(0, previous - value) : '—'}</td>
              <td>{previous != null ? percent(Math.max(0, previous - value), previous) : '—'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function OperationsTotals({ data }: { data: LandingMetricsReportDTO }) {
  return (
    <section className={styles.operations} aria-labelledby="operations-heading">
      <div>
        <h2 id="operations-heading">고객 앱 운영 누적</h2>
        <p className={styles.chartNote}>
          전체 기간의 고객 앱 주문과 인증·설문 기록입니다. 위에서 선택한 기간·기기 필터는 랜딩
          통계에 적용됩니다.
        </p>
      </div>
      <div className={styles.funnels}>
        <Panel className={styles.funnel}>
          <h3>기존 고객 앱 주문</h3>
          <p>
            기존 고객 앱의 상품 선택부터 주문 완료까지 도달한 방문 탭 수입니다. 외부 플랫폼 기결제
            접수는 제외합니다.
          </p>
          <Funnel
            stages={orderStages.map(([id, name]) => [
              name,
              data.orders.find((o) => o.stage === id)?.visits ?? 0,
            ])}
          />
          <p>전체 입금 확정 {data.confirmedPayments}건</p>
        </Panel>
        <Panel className={styles.funnel}>
          <h3>주문 이후 전환</h3>
          <p>
            누적 주문 기준 · 신규 가입 {data.postOrder.signup}건 · 기존 회원 로그인{' '}
            {data.postOrder.login}건
          </p>
          <Funnel
            stages={[
              ['주문 완료', data.postOrder.completed],
              ['가입 또는 로그인', data.postOrder.authenticated],
              ['설문 시작', data.postOrder.surveyStarted],
              ['설문 제출', data.postOrder.surveySubmitted],
            ]}
          />
        </Panel>
      </div>
    </section>
  );
}

const ranges = [
  { value: '7', label: '최근 7일' },
  { value: '30', label: '최근 30일' },
];
const devices = [
  { value: 'all', label: '모든 기기' },
  { value: 'mobile', label: '모바일' },
  { value: 'desktop', label: '데스크톱' },
];

function Reports() {
  const [days, setDays] = useState('7');
  const [device, setDevice] = useState('all');
  const [attempt, setAttempt] = useState(0);
  const key = new URLSearchParams({ days, device }).toString();
  const [result, setResult] = useState<{ key: string; data: LandingMetricsReportDTO }>();
  const [failure, setFailure] = useState<{ key: string; message: string }>();
  useEffect(() => {
    const stop = new AbortController();
    api<LandingMetricsReportDTO>('/analytics/metrics?' + key, { signal: stop.signal })
      .then((data) => {
        if (!stop.signal.aborted) {
          setResult({ key, data });
          setFailure(undefined);
        }
      })
      .catch((error: Error) => {
        if (!stop.signal.aborted) setFailure({ key, message: error.message });
      });
    return () => stop.abort();
  }, [key, attempt]);
  const pending = result?.key !== key;
  const error = failure?.key === key && failure.message;
  const report = result?.data;
  const comparison = report?.comparison;
  return (
    <>
      <section className={styles.landing} aria-labelledby="landing-heading">
        <header className={styles.landingHeader}>
          <div>
            <h2 id="landing-heading">랜딩페이지</h2>
            <p>방문 행동과 맞춤설계 주문 전환</p>
          </div>
          <div className={styles.filters}>
            <RadioPills
              label="조회 기간"
              options={ranges}
              value={days}
              onValueChange={setDays}
              className={styles.periodSelect}
            />
            <SelectField
              label="접속 기기"
              hideLabel
              value={device}
              onValueChange={setDevice}
              options={devices}
            />
          </div>
        </header>
        {error ? (
          <div role="alert" className={styles.retry}>
            {error}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setFailure(undefined);
                setAttempt(attempt + 1);
              }}
            >
              다시 조회
            </Button>
          </div>
        ) : (
          pending && <Loading />
        )}
        {comparison && (
          <div className={styles.reportContent} hidden={pending || !!error}>
            <PeriodCharts current={comparison.current} previous={comparison.previous} />
            <LandingCharts
              data={comparison.current}
              previous={comparison.previous}
              filterKey={result?.key ?? key}
            />
          </div>
        )}
        {report && !comparison && !pending && !error && (
          <Notice>기간 비교 데이터를 불러올 수 없습니다.</Notice>
        )}
      </section>
      {report && <OperationsTotals data={report} />}
    </>
  );
}

export default function MetricsPage() {
  const [session, setSession] = useState<SessionDTO>();
  const [error, setError] = useState('');
  useEffect(() => {
    const stop = new AbortController();
    api<SessionDTO>('/session', { signal: stop.signal })
      .then((data) => {
        if (stop.signal.aborted) return;
        if (data.fixture) {
          window.location.replace('/');
          return;
        }
        setSession(data);
      })
      .catch((failure: Error) => {
        if (!stop.signal.aborted) setError(failure.message);
      });
    return () => stop.abort();
  }, []);
  return (
    <main id="main" className={styles.metrics}>
      <AppBar
        className={styles.appBar}
        brand={<AppBarBrand />}
        actions={
          <Link href="/" className={styles.homeLink}>
            <Icon name="solar/arrow-left-linear" size={16} />
            운영 홈
          </Link>
        }
      />
      <h1 className={styles.pageTitle}>운영 지표</h1>
      <Notice>{developmentNotice}</Notice>
      {session?.staffWorkspace === 'demo' && <Notice>체험 공간의 방문·주문 기록입니다.</Notice>}
      {error ? (
        <p role="alert">{error} 운영 홈에서 직원 계정으로 로그인해주세요.</p>
      ) : session ? (
        <Reports />
      ) : (
        <Loading />
      )}
    </main>
  );
}
