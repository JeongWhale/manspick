// 선택한 기간과 기기에서 홈의 섹션별 도달, 이탈과 클릭 항목을 표시합니다.
import { useState } from 'react';
import type { LandingPeriodDTO, MetricsDTO } from '@manspick/contracts';
import { landingSectionLabels, landingTargetLabels } from '@manspick/domain';
import { Button, EmptyState, Panel } from '@manspick/design-system/components';
import { SelectField, Tabs } from '@manspick/design-system/patterns';
import styles from './metrics.module.css';

const sectionLabels = new Map(Object.entries(landingSectionLabels));
const sectionOrder = [...sectionLabels.keys()];
const targetLabels = new Map(Object.entries(landingTargetLabels));
const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const metrics = [
  {
    value: 'reach',
    label: '도달',
    description: '랜딩 조회 한 번에 같은 섹션을 여러 번 봐도 도달은 한 번으로 셉니다.',
  },
  {
    value: 'exit',
    label: '이탈률',
    description:
      '섹션에 도달한 랜딩 조회 중 이 섹션에서 페이지를 떠난 비율입니다. 상담이나 주문으로 이동한 경우도 포함합니다.',
  },
  {
    value: 'dwell',
    label: '평균 체류',
    description: '탭이 보이는 동안 해당 섹션에 머문 시간을 합산해 섹션 도달 수로 나눕니다.',
  },
  {
    value: 'click',
    label: '클릭',
    description: '섹션의 버튼·링크를 누른 횟수입니다. 한 방문에서 세 번 누르면 3회로 셉니다.',
  },
] as const;

type Section = Omit<MetricsDTO['sections'][number], 'device'>;
type Metric = (typeof metrics)[number]['value'];

function sectionName(id: string) {
  return sectionLabels.get(id) ?? id.replace(/^section-/, '섹션 ');
}

function sectionTotals(rows: MetricsDTO['sections'], knownSections: Set<string>) {
  const totals = new Map<string, Section>();
  for (const section of knownSections) {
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

function SectionBars({
  rows,
  previousRows,
  metric,
}: {
  rows: Section[];
  previousRows: Section[];
  metric: Metric;
}) {
  const unit = { reach: '회', exit: '%', dwell: '초', click: '회' }[metric];
  const bySection = new Map(previousRows.map((row) => [row.section, row]));
  const values = rows.map((row) => ({
    ...row,
    value: chartValue(row, metric),
    previous: chartValue(
      bySection.get(row.section) ?? {
        section: row.section,
        views: 0,
        exits: 0,
        durationMs: 0,
        clicks: 0,
      },
      metric,
    ),
  }));
  const max = metric === 'exit' ? 100 : Math.max(1, ...values.map((row) => row.value ?? 0));
  return (
    <dl className={styles.bars}>
      {values.map(({ section, views, exits, value, previous }) => (
        <div key={section} className={styles.barRow}>
          <dt>{sectionName(section)}</dt>
          <dd>
            <span className={styles.track} aria-hidden="true">
              <span style={{ width: `${Math.min(100, ((value ?? 0) / max) * 100)}%` }} />
            </span>
            <span className={styles.value}>
              {value === null ? '—' : number.format(value) + unit}
              <small>직전 {previous === null ? '—' : number.format(previous) + unit}</small>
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
  previous,
  sections,
}: {
  rows: MetricsDTO['clickTargets'];
  previous: MetricsDTO['clickTargets'];
  sections: Section[];
}) {
  const [section, setSection] = useState('all');
  const [expanded, setExpanded] = useState(false);
  const totals = new Map<
    string,
    { section: string; target: string | null; clicks: number; prior: number }
  >();
  for (const [field, entries] of [
    ['clicks', rows],
    ['prior', previous],
  ] as const) {
    for (const row of entries) {
      if (section !== 'all' && row.section !== section) continue;
      const key = row.section + '/' + (row.target ?? '');
      const item = totals.get(key) ?? {
        section: row.section,
        target: row.target,
        clicks: 0,
        prior: 0,
      };
      item[field] += row.clicks;
      totals.set(key, item);
    }
  }
  const ranked = [...totals.values()].sort((a, b) => b.clicks - a.clicks || b.prior - a.prior);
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
      <p className={styles.chartNote}>
        섹션 안에서 누른 항목의 횟수입니다. 과거 기록 중 대상이 없는 클릭은 미분류로 표시합니다.
      </p>
      {visible.length === 0 ? (
        <EmptyState title="기록된 클릭이 없습니다" />
      ) : (
        <ol className={styles.targets}>
          {visible.map(({ section: id, target, clicks, prior }) => (
            <li key={id + '/' + target}>
              <div>
                <small>{sectionName(id)}</small>
                <span>{target ? (targetLabels.get(target) ?? target) : '미분류'}</span>
              </div>
              <div className={styles.stageValue}>
                <strong>{number.format(clicks)}회</strong>
                <small>직전 {number.format(prior)}회</small>
              </div>
              <span className={styles.track} aria-hidden="true">
                <span style={{ width: `${(100 * clicks) / Math.max(1, ranked[0].clicks)}%` }} />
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

export function LandingCharts({
  data,
  previous,
  filterKey,
}: {
  data: LandingPeriodDTO;
  previous: LandingPeriodDTO;
  filterKey: string;
}) {
  const [metric, setMetric] = useState('exit');
  const hasActivity =
    data.pageViews + previous.pageViews > 0 || data.sections.length + previous.sections.length > 0;
  const knownSections = new Set(hasActivity ? sectionOrder : []);
  for (const row of [...data.sections, ...previous.sections]) knownSections.add(row.section);
  const sections = sectionTotals(data.sections, knownSections);
  return (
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
                  <SectionBars
                    rows={sections}
                    previousRows={sectionTotals(previous.sections, knownSections)}
                    metric={item.value}
                  />
                </>
              ),
            }))}
          />
        )}
      </Panel>
      <ClickTargets
        key={filterKey}
        rows={data.clickTargets}
        previous={previous.clickTargets}
        sections={sections}
      />
    </div>
  );
}
