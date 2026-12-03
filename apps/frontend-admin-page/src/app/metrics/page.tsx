// 직원이 열 수 있는 독립 지표 페이지입니다.
'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { MetricsDTO, SessionDTO } from '@manspick/contracts';
import { api } from '@manspick/web/client';
import { AppBar, AppBarBrand, Loading, Notice, Panel } from '@manspick/design-system/components';
import { Icon } from '@manspick/design-system/icons';
import { developmentNotice } from '../../features/workspace/model';
import { LandingCharts } from './landing-charts';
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

export default function MetricsPage() {
  const [demo, setDemo] = useState(false);
  const [data, setData] = useState<MetricsDTO>(),
    [error, setError] = useState('');
  useEffect(() => {
    const stop = new AbortController();
    api<SessionDTO>('/session', { signal: stop.signal })
      .then(async (session) => {
        if (stop.signal.aborted) return;
        if (session.fixture) {
          window.location.replace('/');
          return;
        }
        setDemo(session.staffWorkspace === 'demo');
        const metrics = await api<MetricsDTO>('/analytics/metrics', { signal: stop.signal });
        if (!stop.signal.aborted) setData(metrics);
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
      {demo && <Notice>체험 공간의 방문·주문 기록입니다.</Notice>}
      {error ? (
        <p role="alert">{error} 운영 홈에서 직원 계정으로 로그인해주세요.</p>
      ) : !data ? (
        <Loading />
      ) : (
        <>
          <LandingCharts data={data} />
          <div className={styles.funnels}>
            <Panel className={styles.funnel}>
              <h2>자사 주문</h2>
              <p>외부 플랫폼 기결제 접수를 제외한 누적 방문 탭입니다.</p>
              <Funnel
                stages={orderStages.map(([id, name]) => [
                  name,
                  data.orders.find((o) => o.stage === id)?.visits ?? 0,
                ])}
              />
              <p>전체 입금 확정 {data.confirmedPayments}건</p>
            </Panel>
            <Panel className={styles.funnel}>
              <h2>주문 이후 전환</h2>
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
        </>
      )}
    </main>
  );
}
