// 어드민 지표 화면에 공개하는 집계 결과이며 개별 방문자·고객 정보는 포함하지 않습니다.
export interface LandingDailyDTO {
  date: string;
  sessions: number;
  pageViews: number;
  clicks: number;
  started: number;
  results: number;
  reservations: number;
  paid: number;
  consultation: number;
  reservation: number;
  ordinary: number;
  pending: number;
}

export interface LandingPeriodDTO {
  startDate: string;
  endDate: string;
  sessions: number;
  pageViews: number;
  legacyPageViews: number;
  clicks: number;
  funnel: {
    started: number;
    results: number;
    reservations: number;
    paid: number;
    resultConsultations: number;
  };
  outcomes: { consultation: number; reservation: number; ordinary: number; pending: number };
  exitSections: { section: string; consultation: number; reservation: number; ordinary: number }[];
  daily: LandingDailyDTO[];
  sections: MetricsDTO['sections'];
  clickTargets: MetricsDTO['clickTargets'];
}

export interface LandingComparisonDTO {
  days: 7 | 30;
  current: LandingPeriodDTO;
  previous: LandingPeriodDTO;
}

export interface MetricsDTO {
  visits: { device: string; visits: number }[];
  sections: {
    device: string;
    section: string;
    views: number;
    exits: number;
    clicks: number;
    durationMs: number;
  }[];
  clickTargets: { device: string; section: string; target: string | null; clicks: number }[];
  orders: { stage: string; visits: number }[];
  postOrder: {
    completed: number;
    signup: number;
    login: number;
    authenticated: number;
    surveyStarted: number;
    surveySubmitted: number;
  };
  confirmedPayments: number;
}

export interface LandingMetricsReportDTO extends Pick<
  MetricsDTO,
  'orders' | 'postOrder' | 'confirmedPayments'
> {
  comparison: LandingComparisonDTO;
}
