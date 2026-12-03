// 선택 기간과 직전 기간의 일별 추이, 맞춤설계 전환, 방문 결과를 비교합니다.
import { useState } from 'react';
import type { LandingPeriodDTO } from '@manspick/contracts';
import { landingSectionLabels } from '@manspick/domain';
import { Accordion, Panel } from '@manspick/design-system/components';
import { SelectField } from '@manspick/design-system/patterns';
import styles from './metrics.module.css';

const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 });
const summary = [
  [
    'sessions',
    '방문 세션',
    '같은 브라우저의 방문을 묶습니다. 30분 동안 활동이 없으면 다음 활동부터 새 세션입니다.',
  ],
  [
    'pageViews',
    '랜딩 조회',
    '홈을 열 때마다 1회입니다. 한 세션에서 홈을 다시 열면 조회가 추가됩니다.',
  ],
  [
    'clicks',
    '랜딩 클릭',
    '홈에서 버튼이나 링크를 누른 횟수입니다. 같은 버튼의 반복 클릭도 포함합니다.',
  ],
] as const;
const funnelStages = [
  ['started', '맞춤설계 시작', '맞춤설계 주문 화면에 진입'],
  ['results', '추천 결과 확인', '패키지 결과를 열람 (상품 바로가기 포함)'],
  ['reservations', '예약 시작', '결과 확인 후 예약자 정보 화면에 진입'],
  ['paid', '결제 완료', '결제사에서 실제 승인을 확인'],
] as const;
const outcomeTypes = [
  ['reservation', '주문·예약 이동', '맞춤설계 또는 예약 화면에 진입'],
  ['consultation', '상담 이동', '카카오톡 상담 또는 전화 링크를 클릭'],
  ['ordinary', '일반 이탈', '주문·상담 이동 없이 홈 종료를 관측'],
  ['pending', '결과 미확인', '주문·상담 이동과 홈 종료 기록이 모두 없음'],
] as const;
const trends = [
  ...summary.map(([value, label]) => ({ value, label })),
  ...funnelStages.map(([value, label]) => ({ value, label })),
  ...outcomeTypes.map(([value, label]) => ({ value, label })),
];
type Trend = (typeof trends)[number]['value'];
type Periods = { current: LandingPeriodDTO; previous: LandingPeriodDTO };

function shortDate(date: string) {
  return date.slice(5).replace('-', '.');
}

function change(current: number, previous: number) {
  const difference = current - previous;
  if (difference === 0) return '변화 없음';
  if (previous === 0) return '신규 집계';
  return (
    (difference > 0 ? '+' : '−') + number.format(Math.abs((difference / previous) * 100)) + '%'
  );
}

function rate(value: number, base: number) {
  return base ? number.format((value / base) * 100) + '%' : '—';
}

function DailyTrend({ current, previous }: Periods) {
  const [metric, setMetric] = useState<Trend>('sessions');
  const label = trends.find((option) => option.value === metric)?.label;
  const high = Math.max(
    1,
    ...current.daily.map((d) => d[metric]),
    ...previous.daily.map((d) => d[metric]),
  );
  const ceiling = Math.ceil(high / 2) * 2;
  const points = (days: LandingPeriodDTO['daily']) =>
    days
      .map(
        (row, index) =>
          `${(100 * index) / Math.max(1, days.length - 1)},${100 - (100 * row[metric]) / ceiling}`,
      )
      .join(' ');
  const ticks = [
    current.startDate,
    current.daily[Math.floor(current.daily.length / 2)]?.date,
    current.endDate,
  ];

  return (
    <Panel aria-labelledby="daily-heading" className={styles.chartPanel}>
      <div className={styles.cardHeading}>
        <h3 id="daily-heading">일별 추이</h3>
        <SelectField
          label="일별 비교 지표"
          hideLabel
          value={metric}
          options={trends}
          onValueChange={(value) => setMetric(value as Trend)}
        />
      </div>
      <div className={styles.legend} aria-label="기간별 선 구분">
        <span>
          이번 기간 {shortDate(current.startDate)}–{shortDate(current.endDate)}
        </span>
        <span>
          직전 기간 {shortDate(previous.startDate)}–{shortDate(previous.endDate)}
        </span>
      </div>
      <p className={styles.chartNote}>
        각 기간의 첫날부터 같은 순서로 비교합니다. 세션 지표는 세션이 시작된 날짜를 기준으로 셉니다.
      </p>
      <div
        className={styles.plot}
        role="img"
        aria-label={label + '의 일별 비교. 아래 표에서 날짜별 수치를 확인할 수 있습니다.'}
      >
        <div className={styles.axisY} aria-hidden="true">
          <span>{number.format(ceiling)}</span>
          <span>{number.format(ceiling / 2)}</span>
          <span>0</span>
        </div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {[0, 50, 100].map((y) => (
            <line
              key={y}
              x1="0"
              x2="100"
              y1={y}
              y2={y}
              className={styles.gridLine}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <polyline
            points={points(previous.daily)}
            className={styles.previousLine}
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={points(current.daily)}
            className={styles.currentLine}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <div className={styles.axisX} aria-hidden="true">
          {ticks.map((day, i) => (
            <span key={i}>{day && shortDate(day)}</span>
          ))}
        </div>
      </div>
      <Accordion title="날짜별 수치 보기" className={styles.dailyTable}>
        <table aria-label={label + ' 날짜별 비교'}>
          <thead>
            <tr>
              <th scope="col">이번 기간</th>
              <th scope="col">{label}</th>
              <th scope="col">직전 기간</th>
              <th scope="col">{label}</th>
            </tr>
          </thead>
          <tbody>
            {current.daily.map((day, i) => (
              <tr key={day.date}>
                <th scope="row">
                  <time dateTime={day.date}>{shortDate(day.date)}</time>
                </th>
                <td>{number.format(day[metric])}</td>
                <td>{previous.daily[i] && shortDate(previous.daily[i].date)}</td>
                <td>{number.format(previous.daily[i]?.[metric] ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Accordion>
    </Panel>
  );
}

function CompareBars({ value, prior, max }: { value: number; prior: number; max: number }) {
  return (
    <div className={styles.barPair} aria-hidden="true">
      <span style={{ width: `${max ? (value * 100) / max : 0}%` }} />
      <span style={{ width: `${max ? (prior * 100) / max : 0}%` }} />
    </div>
  );
}

export function PeriodCharts({ current, previous }: Periods) {
  const maxStarted = Math.max(current.funnel.started, previous.funnel.started);
  const maxOutcome = Math.max(current.sessions, previous.sessions);
  const exitSections = new Map(current.exitSections.map((row) => [row.section, row]));
  const priorExits = new Map(previous.exitSections.map((row) => [row.section, row]));
  const sectionNames = new Set([...exitSections.keys(), ...priorExits.keys()]);
  return (
    <>
      <p className={styles.windowNote}>
        <strong>
          {current.startDate} ~ {current.endDate}
        </strong>{' '}
        · 직전 {previous.startDate} ~ {previous.endDate}
        <span>
          서울 시간 기준입니다. 오늘 수치는 지금까지, 직전 기간의 마지막 날은 하루 전체를
          집계합니다.
        </span>
      </p>
      <dl className={styles.summary}>
        {summary.map(([key, label, description]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              {number.format(current[key])}
              <small>{key === 'sessions' ? '세션' : '회'}</small>
            </dd>
            <dd className={styles.change}>
              <strong>
                {key === 'sessions' && previous.sessions === 0 && previous.legacyPageViews > 0
                  ? '세션 비교 기준 없음'
                  : change(current[key], previous[key])}
              </strong>{' '}
              · 직전 {number.format(previous[key])}
            </dd>
            <dd className={styles.metricMeaning}>{description}</dd>
          </div>
        ))}
      </dl>
      {(current.legacyPageViews > 0 || previous.legacyPageViews > 0) && (
        <p className={styles.chartNote}>
          세션 수집 전 랜딩 조회는 이번 기간 {number.format(current.legacyPageViews)}회, 직전 기간{' '}
          {number.format(previous.legacyPageViews)}회입니다. 이 기록은 조회·클릭·섹션 통계에만
          포함됩니다.
        </p>
      )}
      <DailyTrend current={current} previous={previous} />
      <div className={styles.funnels}>
        <Panel className={styles.chartPanel} aria-labelledby="journey-heading">
          <h3 id="journey-heading">맞춤설계 주문 전환</h3>
          <p className={styles.conversion}>
            결제 완료율 <strong>{rate(current.funnel.paid, current.funnel.started)}</strong>
            <small>
              직전 {rate(previous.funnel.paid, previous.funnel.started)} · 맞춤설계를 시작한 세션
              기준
            </small>
          </p>
          <p className={styles.chartNote}>
            같은 세션에서 아래 단계를 순서대로 거친 수입니다. 첫 단계 이후에는 바로 전 단계에서
            넘어온 비율을 표시합니다.
          </p>
          <div className={styles.legend}>
            <span>이번 기간</span>
            <span>직전 기간</span>
          </div>
          <ol className={styles.comparisons}>
            {funnelStages.map(([key, label, meaning], i) => (
              <li key={key}>
                <div>
                  <strong>{label}</strong>
                  <span>{meaning}</span>
                </div>
                <div className={styles.stageValue}>
                  <strong>{number.format(current.funnel[key])}세션</strong>
                  <span>
                    직전 {number.format(previous.funnel[key])}
                    {i > 0 &&
                      ' · 전 단계 대비 ' +
                        rate(current.funnel[key], current.funnel[funnelStages[i - 1][0]])}
                  </span>
                </div>
                <CompareBars
                  value={current.funnel[key]}
                  prior={previous.funnel[key]}
                  max={maxStarted}
                />
              </li>
            ))}
          </ol>
          <p className={styles.chartNote}>
            추천 결과에서 상담 클릭{' '}
            <strong>{number.format(current.funnel.resultConsultations)}세션</strong> · 결과 확인
            대비 {rate(current.funnel.resultConsultations, current.funnel.results)} · 직전{' '}
            {number.format(previous.funnel.resultConsultations)}세션. 현재 추천 결과의 공개 버튼은
            카카오톡 상담으로 연결됩니다. 결제 완료는 실제 승인 건만 집계합니다.
          </p>
        </Panel>
        <Panel className={styles.chartPanel} aria-labelledby="outcome-heading">
          <h3 id="outcome-heading">방문 세션의 결과</h3>
          <p className={styles.chartNote}>
            한 세션을 한 곳에만 포함합니다. 비율은 이번 기간 전체 방문 세션 중 각 결과의 비중입니다.
          </p>
          <div className={styles.legend}>
            <span>이번 기간</span>
            <span>직전 기간</span>
          </div>
          <ul className={styles.comparisons}>
            {outcomeTypes.map(([key, label, meaning]) => (
              <li key={key}>
                <div>
                  <strong>{label}</strong>
                  <span>{meaning}</span>
                </div>
                <div className={styles.stageValue}>
                  <strong>{number.format(current.outcomes[key])}세션</strong>
                  <span>
                    직전 {number.format(previous.outcomes[key])} · 비중{' '}
                    {rate(current.outcomes[key], current.sessions)}
                  </span>
                </div>
                <CompareBars
                  value={current.outcomes[key]}
                  prior={previous.outcomes[key]}
                  max={maxOutcome}
                />
              </li>
            ))}
          </ul>
          <p className={styles.chartNote}>
            예약 시작, 상담 클릭, 맞춤설계 진입 순으로 우선합니다. 상담 이동은 연락 버튼을 누른
            행동이며 상담 접수·예약 확정 여부는 확인할 수 없습니다.
          </p>
          <Accordion title="마지막 랜딩 섹션별 결과" className={styles.dailyTable}>
            <p>
              각 기간에 홈을 떠난 기록이 있는 세션을 마지막 이탈 섹션에 한 번씩 표시합니다.
              주문·상담은 세션 전체의 행동을 기준으로 분류합니다.
            </p>
            {sectionNames.size > 0 ? (
              <table aria-label="마지막 랜딩 섹션별 세션 결과">
                <thead>
                  <tr>
                    <th scope="col">섹션</th>
                    <th scope="col">주문·예약</th>
                    <th scope="col">상담</th>
                    <th scope="col">일반 이탈</th>
                  </tr>
                </thead>
                <tbody>
                  {[...sectionNames].map((section) => (
                    <tr key={section}>
                      <th scope="row">
                        {Object.hasOwn(landingSectionLabels, section)
                          ? landingSectionLabels[section as keyof typeof landingSectionLabels]
                          : section}
                      </th>
                      {(['reservation', 'consultation', 'ordinary'] as const).map((key) => (
                        <td key={key}>
                          {number.format(exitSections.get(section)?.[key] ?? 0)}
                          <small>직전 {number.format(priorExits.get(section)?.[key] ?? 0)}</small>
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p>홈 이탈 섹션이 관측된 세션이 없습니다.</p>
            )}
          </Accordion>
        </Panel>
      </div>
    </>
  );
}
