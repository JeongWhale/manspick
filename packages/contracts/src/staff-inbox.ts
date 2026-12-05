// 직원의 담당 알림, 미확인 개수와 읽음 처리 결과를 전달합니다.
export interface StaffInboxItemDTO {
  id: string;
  bookingId: string;
  kind:
    | 'assignment'
    | 'schedule_confirmed'
    | 'staff_schedule_updated'
    | 'survey_submitted'
    | 'time_options_resubmitted';
  body: string;
  customerName: string;
  startsAt: string | null;
  status: 'pending' | 'sent' | 'failed';
  deliveryQueued: number;
  createdAt: string;
  readAt: string | null;
}

export interface StaffInboxUnreadCountDTO {
  unreadCount: number;
}

export interface StaffInboxDTO extends StaffInboxUnreadCountDTO {
  items: StaffInboxItemDTO[];
  externalMessages: boolean;
  nextCursor?: string;
}

export interface StaffInboxReadDTO extends StaffInboxUnreadCountDTO {
  readAt: string;
}
