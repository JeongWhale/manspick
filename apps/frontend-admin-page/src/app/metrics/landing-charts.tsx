// 선택한 기기의 랜딩 방문, 섹션별 행동과 클릭한 항목을 누적 집계로 보여줍니다.
import { useState } from 'react';
import type { MetricsDTO } from '@manspick/contracts';
import { landingSectionLabels, landingTargetLabels } from '@manspick/domain';
import { Button, EmptyState, Panel } from '@manspick/design-system/components';
import { SelectField, Tabs } from '@manspick/design-system/patterns';
import styles from './metrics.module.css';

const devices = [
  { value: 'all', label: '모든 기기' },
  { value: 'mobile', label: '모바일' },
  { value: 'desktop', label: '데스크톱' },
];
const sectionLabels = new Map(Object.entries(landingSectionLabels));
const sectionOrder = [...sectionLabels.keys()];
const targetLabels = new Map(Object.entries(landingTargetLabels));
const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const metrics = [
  { value: 'reach', label: '도달', description: '각 섹션을 본 방문 수입니다.' },
  {
    value: 'exit',
    label: '이탈률',
    description: '섹션에 도달한 방문 중 해당 섹션에서 이탈이 관측된 비율입니다.',
  },
  {
    value: 'dwell',
    label: '평균 체류',
    description: '해당 섹션이 화면에 보인 시간을 합산해 도달한 방문 수로 나눕니다.',
  },
  { value: 'click', label: '클릭', description: '각 섹션에서 버튼이나 링크 등을 누른 횟수입니다.' },
] as const;

type Section = Omit<MetricsDTO['sections'][number], 'device'>;
type Metric = (typeof metrics)[number]['value'];

function sectionName(id: string) {
  return sectionLabels.get(id) ?? id.replace(/^section-/, '섹션 ');
}

function sectionTotals(rows: MetricsDTO['sections'], visits: number) {
  if (visits === 0 && rows.length === 0) return [];
  const totals = new Map<string, Section>();
  for (const section of sectionOrder) {
    totals.set(section, { section, views: 0, exits: 0, durationMs: 0, clicks: 0 });
  }
  for (const { section, views, exits, durationMs, clicks } of rows) {
    const total = totals.get(section) ?? { section, views: 0, exits: 0, durationMs: 0, clicks: 0 };
    total.views += views;
    total.exits += exits;
    total.durationMs += durationMs;
    total.clicks += clicks;
    totals.set(section, total);
  }
  return [...totals.values()];
}

function chartValue(row: Section, metric: Metric) {
  if (metric === 'exit') return row.views ? (row.exits / row.views) * 100 : null;
  if (metric === 'dwell') return row.views ? row.durationMs / row.views / 1000 : null;
  return metric === 'reach' ? row.views : row.clicks;
}

function SectionBars({ rows, metric }: { rows: Section[]; metric: Metric }) {
  const unit = { reach: '회', exit: '%', dwell: '초', click: '회' }[metric];
  const values = rows.map((row) => ({ ...row, value: chartValue(row, metric) }));
  const max = metric === 'exit' ? 100 : Math.max(1, ...values.map((row) => row.value ?? 0));
  return (
    <dl className={styles.bars}>
      {values.map(({ section, views, exits, value }) => (
        <div key={section} className={styles.barRow}>
          <dt>{sectionName(section)}</dt>
          <dd>
            <span className={styles.track} aria-hidden="true">
              <span style={{ width: `${Math.min(100, ((value ?? 0) / max) * 100)}%` }} />
            </span>
            <span className={styles.value}>
              {value === null ? '—' : number.format(value) + unit}
              {metric === 'exit' && (
                <small>
                  이탈 {number.format(exits)} / 도달 {number.format(views)}
                </small>
              )}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ClickTargets({
  rows,
  sections,
}: {
  rows: MetricsDTO['clickTargets'];
  sections: Section[];
}) {
  const [section, setSection] = useState('all');
  const [expanded, setExpanded] = useState(false);
  const totals = new Map<string, { section: string; target: string | null; clicks: number }>();
  for (const row of rows) {
    if (section !== 'all' && row.section !== section) continue;
    const key = row.section + '/' + (row.target ?? '');
    const previous = totals.get(key);
    totals.set(key, { ...row, clicks: (previous?.clicks ?? 0) + row.clicks });
  }
  const ranked = [...totals.values()].sort((a, b) => b.clicks - a.clicks);
  const visible = expanded ? ranked : ranked.slice(0, 6);

  return (
    <Panel aria-labelledby="click-heading" className={styles.chartPanel}>
      <div className={styles.cardHeading}>
        <h3 id="click-heading">클릭한 항목</h3>
        <SelectField
          label="클릭 섹션"
          hideLabel
          value={section}
          onValueChange={(value) => {
            setSection(value);
            setExpanded(false);
          }}
          options={[
            { value: 'all', label: '전체 섹션' },
            ...sections.map(({ section: id }) => ({ value: id, label: sectionName(id) })),
          ]}
        />
      </div>
      {visible.length === 0 ? (
        <EmptyState title="기록된 클릭이 없습니다" />
      ) : (
        <ol className={styles.targets}>
          {visible.map(({ section: id, target, clicks }) => (
            <li key={id + '/' + target}>
              <div>
                <small>{sectionName(id)}</small>
                <span>{target ? (targetLabels.get(target) ?? target) : '미분류'}</span>
              </div>
              <strong>{number.format(clicks)}회</strong>
              <span className={styles.track} aria-hidden="true">
                <span style={{ width: `${(100 * clicks) / ranked[0].clicks}%` }} />
              </span>
            </li>
          ))}
        </ol>
      )}
      {ranked.length > 6 && (
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? '접기' : `전체 ${number.format(ranked.length)}개 보기`}
        </Button>
      )}
    </Panel>
  );
}

export function LandingCharts({ data }: { data: MetricsDTO }) {
  const [device, setDevice] = useState('all');
  const [metric, setMetric] = useState('exit');
  const matchesDevice = (row: { device: string }) => device === 'all' || row.device === device;
  const visits = data.visits.filter(matchesDevice).reduce((sum, row) => sum + row.visits, 0);
  const sections = sectionTotals(data.sections.filter(matchesDevice), visits);
  const targets =
    data.clickTargets ??
    data.sections.filter((row) => row.clicks > 0).map((row) => ({ ...row, target: null }));
  const summary = [
    ['랜딩 방문', visits],
    ['관측된 이탈', sections.reduce((sum, row) => sum + row.exits, 0)],
    ['전체 클릭', sections.reduce((sum, row) => sum + row.clicks, 0)],
  ] as const;

  return (
    <section className={styles.landing} aria-labelledby="landing-heading">
      <header className={styles.landingHeader}>
        <div>
          <h2 id="landing-heading">랜딩페이지</h2>
          <p>전체 기간 누적</p>
        </div>
        <SelectField
          label="접속 기기"
          hideLabel
          value={device}
          onValueChange={setDevice}
          options={devices}
        />
      </header>
      <dl className={styles.summary}>
        {summary.map(([label, total]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {number.format(total)}
              <small>회</small>
            </dd>
          </div>
        ))}
      </dl>
      <div className={styles.charts}>
        <Panel aria-labelledby="section-heading" className={styles.chartPanel}>
          <h3 id="section-heading">섹션별 행동</h3>
          {sections.length === 0 ? (
            <EmptyState title="기록된 섹션 방문이 없습니다" />
          ) : (
            <Tabs
              label="섹션 지표"
              variant="flush"
              value={metric}
              onValueChange={setMetric}
              items={metrics.map((item) => ({
                value: item.value,
                label: item.label,
                content: metric === item.value && (
                  <>
                    <p className={styles.chartNote}>{item.description}</p>
                    <SectionBars rows={sections} metric={item.value} />
                  </>
                ),
              }))}
            />
          )}
        </Panel>
        <ClickTargets key={device} rows={targets.filter(matchesDevice)} sections={sections} />
      </div>
    </section>
  );
}
