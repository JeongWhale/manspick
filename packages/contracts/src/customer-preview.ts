// 직원 세션에서 고객 화면으로 전달할 조회 전용 데이터입니다.
import type { BookingOverviewDTO } from './booking-resources.ts';
import type { ShootDetail } from './contracts.ts';

export interface CustomerPreviewDTO {
  customerOrigin: string;
  overview: BookingOverviewDTO;
  shoot: ShootDetail;
}
