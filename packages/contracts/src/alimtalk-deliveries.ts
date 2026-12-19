// 솔라피 전송 원장에 남은 알림톡 접수 결과를 관리자 화면에 읽기 전용으로 전달합니다.
export type AlimtalkDeliveryKind =
  | 'staff_assignment'
  | 'staff_schedule_confirmed'
  | 'booking_link'
  | 'customer_message'
  | 'signup_code'
  | 'other';

export type AlimtalkDeliveryState =
  'submitting' | 'accepted' | 'rejected' | 'unknown' | 'retryable';

export interface AlimtalkDeliveryDTO {
  deliveryKey: string;
  kind: AlimtalkDeliveryKind;
  /** 고객 안내 발송은 템플릿 제목을 함께 보냅니다. */
  templateTitle: string | null;
  /** 직원 이름 또는 고객 이름입니다. 전화번호는 원장에 없고 응답에도 담지 않습니다. */
  targetName: string | null;
  bookingId: string | null;
  state: AlimtalkDeliveryState;
  code: string | null;
  updatedAt: string;
}

export interface AlimtalkDeliveriesDTO {
  items: AlimtalkDeliveryDTO[];
}
