// 한국 날짜로 나눈 두 기간의 페이지 행동과 방문 시작일 기준 세션 전환을 집계합니다.
import type {
  LandingComparisonDTO,
  LandingDailyDTO,
  LandingPeriodDTO,
  MetricsDTO,
} from '@manspick/contracts';
import { datePlusDays, koreaDate } from '@manspick/domain';
import { rows } from '../database/statements.ts';
import type { Env } from '../runtime/env.ts';
import { sectionKey } from './analytics.ts';

export type LandingDeviceFilter = 'all' | 'mobile' | 'desktop';

function midnightUtc(date: string) {
  return new Date(date + 'T00:00:00+09:00').toISOString().slice(0, 19).replace('T', ' ');
}

async function period(
  env: Env,
  startDate: string,
  days: 7 | 30,
  device: LandingDeviceFilter,
): Promise<LandingPeriodDTO> {
  const until = datePlusDays(startDate, days);
  const start = midnightUtc(startDate);
  const range = [start, midnightUtc(until), ...(device === 'all' ? [] : [device])];
  const where = `device_type IS NOT NULL AND created_at >= ? AND created_at < ?${device === 'all' ? '' : ' AND device_type=?'}`;

  const [traffic, sections, clickTargets, sessions] = await Promise.all([
    rows<Pick<LandingDailyDTO, 'date' | 'clicks' | 'pageViews'> & { legacyPageViews: number }>(
      env,
      `SELECT date(created_at,'+9 hours') AS date,
          COUNT(DISTINCT CASE WHEN event_name='landing_visit' THEN COALESCE(page_view_id,visitor_id) END) AS pageViews,
          COUNT(DISTINCT CASE WHEN event_name='landing_visit' AND session_id IS NULL THEN COALESCE(page_view_id,visitor_id) END) AS legacyPageViews,
          SUM(event_name='section_click') AS clicks
       FROM analytics_events WHERE ${where} AND (event_name='landing_visit' OR event_name='section_click')
       GROUP BY 1`,
      ...range,
    ),
    rows<MetricsDTO['sections'][number]>(
      env,
      `SELECT device_type AS device,${sectionKey} AS section,COUNT(DISTINCT COALESCE(page_view_id,visitor_id)) AS views,
          COUNT(DISTINCT CASE WHEN event_name='section_exit' THEN COALESCE(page_view_id,visitor_id) END) AS exits,
          SUM(event_name='section_click') AS clicks,COALESCE(SUM(duration_ms),0) AS durationMs
       FROM analytics_events WHERE ${where} AND section IS NOT NULL GROUP BY 1,2 ORDER BY 1,2`,
      ...range,
    ),
    rows<MetricsDTO['clickTargets'][number]>(
      env,
      `SELECT device_type AS device,${sectionKey} AS section,click_target AS target,COUNT(*) AS clicks
       FROM analytics_events WHERE ${where} AND event_name='section_click' GROUP BY 1,2,3 ORDER BY 1,2,clicks DESC,3`,
      ...range,
    ),
    rows<
      Omit<LandingDailyDTO, 'clicks' | 'pageViews'> & {
        resultConsultations: number;
        exitSection: string | null;
      }
    >(
      env,
      `WITH candidates AS (
        SELECT session_id,MIN(created_at) AS first_at FROM analytics_events
        WHERE ${where} AND session_id IS NOT NULL GROUP BY session_id
      ), activity AS (
        SELECT c.session_id,c.first_at,
          MIN(CASE WHEN e.event_name IN ('design_start','design_result') THEN e.created_at END) AS started_at,
          MIN(CASE WHEN e.event_name='design_result' THEN e.created_at END) AS result_at,
          MAX(e.event_name='reservation_start') AS checkout,
          MAX(e.event_name='consult_click' OR (e.event_name='section_click' AND e.click_target IN ('kakao','sticky-kakao','floating-kakao','phone'))) AS consult,
          MAX(e.event_name='section_exit') AS has_exit
        FROM candidates c JOIN analytics_events e ON e.session_id=c.session_id
        WHERE NOT EXISTS (SELECT 1 FROM analytics_events earlier WHERE earlier.session_id=c.session_id AND earlier.created_at < ?)
        GROUP BY c.session_id,c.first_at
      ), reservations AS (
        SELECT r.*,(SELECT MIN(b.created_at) FROM analytics_events b WHERE b.session_id=r.session_id
          AND b.event_name='reservation_start' AND b.created_at >= r.result_at) AS reserved_at
        FROM activity r
      ), scored AS (
        SELECT r.*,
          CASE WHEN checkout THEN 'reservation' WHEN consult THEN 'consultation' WHEN started_at IS NOT NULL THEN 'reservation'
            WHEN has_exit THEN 'ordinary' ELSE 'pending' END AS outcome,
          EXISTS(SELECT 1 FROM landing_checkout_attributions p WHERE p.session_id=r.session_id AND p.approved_at >= r.reserved_at) AS paid,
          EXISTS(SELECT 1 FROM analytics_events e WHERE e.session_id=r.session_id AND e.event_name='consult_click'
            AND e.click_target='result-kakao' AND e.created_at >= r.result_at) AS result_consult
        FROM reservations r
      )
      SELECT date(first_at,'+9 hours') AS date,
        (SELECT ${sectionKey} FROM analytics_events x WHERE x.session_id=scored.session_id AND x.event_name='section_exit'
          ORDER BY x.created_at DESC,x.rowid DESC LIMIT 1) AS exitSection,COUNT(*) AS sessions,
        SUM(started_at IS NOT NULL) AS started,SUM(result_at IS NOT NULL) AS results,SUM(reserved_at IS NOT NULL) AS reservations,
        SUM(paid) AS paid,SUM(result_consult) AS resultConsultations,
        SUM(outcome='consultation') AS consultation,SUM(outcome='reservation') AS reservation,
        SUM(outcome='ordinary') AS ordinary,SUM(outcome='pending') AS pending
      FROM scored GROUP BY 1,2`,
      ...range,
      start,
    ),
  ]);

  const daily: LandingDailyDTO[] = Array.from({ length: days }, (_, index) => {
    const date = datePlusDays(startDate, index);
    const page = traffic.find((row) => row.date === date);
    return {
      date,
      sessions: 0,
      pageViews: page?.pageViews ?? 0,
      clicks: page?.clicks ?? 0,
      started: 0,
      results: 0,
      reservations: 0,
      paid: 0,
      consultation: 0,
      reservation: 0,
      ordinary: 0,
      pending: 0,
    };
  });
  const exitSections = new Map<string, LandingPeriodDTO['exitSections'][number]>();
  for (const row of sessions) {
    const day = daily.find((d) => d.date === row.date)!;
    for (const key of [
      'sessions',
      'started',
      'results',
      'reservations',
      'paid',
      'consultation',
      'reservation',
      'ordinary',
      'pending',
    ] as const)
      day[key] += row[key];
    if (row.exitSection) {
      const exit = exitSections.get(row.exitSection) ?? {
        section: row.exitSection,
        consultation: 0,
        reservation: 0,
        ordinary: 0,
      };
      exit.consultation += row.consultation;
      exit.reservation += row.reservation;
      exit.ordinary += row.ordinary;
      exitSections.set(exit.section, exit);
    }
  }

  const total = (key: Exclude<keyof LandingDailyDTO, 'date'>) =>
    daily.reduce((sum, row) => sum + row[key], 0);

  return {
    startDate,
    endDate: datePlusDays(until, -1),
    daily,
    sections,
    clickTargets,
    exitSections: [...exitSections.values()],
    sessions: total('sessions'),
    pageViews: total('pageViews'),
    clicks: total('clicks'),
    legacyPageViews: traffic.reduce((sum, row) => sum + row.legacyPageViews, 0),
    funnel: {
      started: total('started'),
      results: total('results'),
      reservations: total('reservations'),
      paid: total('paid'),
      resultConsultations: sessions.reduce((sum, row) => sum + row.resultConsultations, 0),
    },
    outcomes: {
      consultation: total('consultation'),
      reservation: total('reservation'),
      ordinary: total('ordinary'),
      pending: total('pending'),
    },
  };
}

export async function landingComparison(
  env: Env,
  days: 7 | 30,
  device: LandingDeviceFilter,
  now = new Date(),
): Promise<LandingComparisonDTO> {
  const start = datePlusDays(koreaDate(now), 1 - days);
  const [current, previous] = await Promise.all([
    period(env, start, days, device),
    period(env, datePlusDays(start, -days), days, device),
  ]);
  return { days, current, previous };
}
