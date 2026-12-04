// 기존 예약의 희망 일정 재조율에 사용하는 요청과 응답입니다.
export interface BookingTimeOption {
  date: string;
  time: string;
}

export interface ReplaceTimeOptionsDTO {
  previousOptionIds: string[];
  timeOptions: BookingTimeOption[];
}

export interface ReplacementCalendarDTO {
  horizonWeeks: number;
  days: { date: string; slots: { time: string; available: boolean }[] }[];
}

export interface StaffScheduleCalendarDTO extends ReplacementCalendarDTO {
  revision: number;
}
