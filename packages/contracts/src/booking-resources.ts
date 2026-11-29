// 고객 진행 요약, 설문 저장과 직원 메모의 업무별 응답입니다.
import type { ShootDetail, TimelineDTO } from './contracts.ts';

export type BookingOverviewDTO = Pick<
  ShootDetail,
  | 'id'
  | 'customerName'
  | 'status'
  | 'paymentState'
  | 'startsAt'
  | 'directorName'
  | 'totalAmount'
  | 'packageId'
  | 'timeOptions'
  | 'confirmedSchedule'
  | 'paymentInstructions'
  | 'notices'
> & {
  revision: number;
  package: Pick<ShootDetail['package'], 'name' | 'duration'>;
  addons: Pick<ShootDetail['addons'][number], 'id' | 'name' | 'quantity'>[];
  survey: Pick<NonNullable<ShootDetail['survey']>, 'submittedAt' | 'pageDone' | 'dueAt'> | null;
  preparation: { location: { meetingPlace: string } } | null;
  plan: { sharedAt: string | null } | null;
  payments: { kind: string; channel: string }[];
};

export interface BookingSurveyDTO {
  bookingRevision: number;
  survey: NonNullable<ShootDetail['survey']> & { revision: number };
  status: ShootDetail['status'];
}

export interface BookingNoteDTO {
  note: ShootDetail['notes'][number];
  event: TimelineDTO;
}

export interface BookingAssignmentDTO {
  directorId: ShootDetail['directorId'];
  directorName: ShootDetail['directorName'];
  revision: number;
  event: TimelineDTO;
  assignmentCandidates?: ShootDetail['assignmentCandidates'];
}
