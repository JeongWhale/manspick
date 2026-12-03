// 로그인한 직원의 월별 근무 불가일과 일정이 잡힌 날짜를 한국 날짜로 전달합니다.
export type StaffDaysOffDTO = { month: string; dates: string[]; bookedDates: string[] };
