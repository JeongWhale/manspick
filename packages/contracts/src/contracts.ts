// 화면 앱과 공통 서버가 주고받는 데이터와 명령의 타입을 정의합니다.

import type {
  AddonRules,
  OperationsPolicy,
  PackageRules,
  ShootStatus,
  StaffRole,
} from '@manspick/domain';

export interface Actor {
  kind: 'staff' | 'customer';
  id: string;
  role: StaffRole | 'customer';
  name: string;
  shootId?: string;
  // 소셜 가입한 회원 고객의 계정입니다. 예약이 없으면 shootId 없이 계정만 있습니다.
  customerId?: string;
  isCeo?: boolean;
}
export interface SessionDTO {
  actor: Actor;
  fixture?: true;
  staffWorkspace?: 'demo';
  shootId?: string;
}

export interface StaffLoginOptionsDTO {
  demo: boolean;
  email: boolean;
  fixtureAccounts?: boolean;
  staffWorkspace?: 'demo';
  localTestAccounts?: { name: string; username: string }[];
}

export interface BookingResultDTO {
  accepted: boolean;
  message: string;
  bookingStatus?: 'complete';
}

export interface StaffAccountDTO {
  fixedDemoLogin?: true;
  id: string;
  username: string | null;
  isCeo: boolean;
  name: string;
  email: string;
  role: StaffRole;
  active: boolean;
  version: number;
}

export interface PackageDTO extends Partial<PackageRules> {
  id: string;
  name: string;
  price: number;
  originalPrice: number;
  duration: number;
  outfits: number;
  description: string;
  active: boolean;
  additionalDifficultyWeight?: number;
}
export interface AddonDTO extends Partial<AddonRules> {
  id: string;
  name: string;
  price: number;
  description: string;
  maxQuantity: number;
  active: boolean;
}
export interface StaffFixtureAssignmentDTO {
  directorId: 'fixture-director' | null;
  confirmedAt: string | null;
  version: number;
}

export interface ShootSummary {
  schedulePriority?: 'today' | 'confirm' | 'scheduled' | 'followUp' | 'complete' | 'other';
  createdAt?: string;
  fixtureAssignment?: StaffFixtureAssignmentDTO;
  id: string;
  customerId?: string;
  customerName: string;
  phoneMasked: string;
  status: ShootStatus;
  statusLabel: string;
  stage: number;
  boardStage?: 1 | 2 | 3 | 4 | 5 | 6 | null;
  packageId: string;
  packageName: string;
  addons: { id: string; name: string }[];
  totalAmount: number;
  startsAt: string | null;
  directorName: string | null;
  paymentState: string;
  pendingNotifications: number;
  nextAction: string;
}
export type ShootListGroup = 'all' | 'today' | 'week' | 'preparation' | 'complete';
export interface ShootListPageDTO {
  shoots: ShootSummary[];
  nextCursor?: string;
  packages?: { id: string; name: string }[];
  groupCounts?: Record<Exclude<ShootListGroup, 'all'>, number>;
}
export interface CustomerDirectoryEntryDTO {
  id: string;
  name: string;
  phone: string;
  phoneMasked: string;
  joinedAt: string | null;
  shoot: Pick<ShootSummary, 'id' | 'packageName' | 'startsAt'> | null;
}
export type CustomerDetailDTO = CustomerDirectoryEntryDTO;

export interface CustomerListPageDTO {
  customers: CustomerDirectoryEntryDTO[];
  nextCursor?: string;
  packages?: Pick<PackageDTO, 'id' | 'name'>[];
}
export interface CustomerBookingHistoryPageDTO {
  total: number;
  bookings: (Pick<ShootSummary, 'id' | 'packageName' | 'startsAt' | 'status'> & {
    createdAt: string;
    boardStage: ShootBoardRowDTO['boardStage'];
  })[];
  nextCursor?: string;
}
export interface ShootBoardRowDTO extends ShootSummary {
  boardStage: 1 | 2 | 3 | 4 | 5 | 6 | null;
  profileSubmitted: boolean;
}
export interface ShootBoardDTO {
  shoots: ShootBoardRowDTO[];
  page: number;
  pageSize: number;
  totalMatches: number;
  matchesByStage: number[];
  counts: {
    total: number;
    today: number;
    pendingTemplates: number;
    pendingTemplateShoots: number;
  };
  facets: {
    packages: { id: string; name: string }[];
    addons: { id: string; name: string }[];
    directors: string[];
  };
}
export interface AssetDTO {
  uploadedByName?: string;
  id: string;
  shootId: string;
  kind: string;
  name: string;
  contentType: string;
  size: number;
  visible: boolean;
  url: string;
  createdAt: string;
  // 목록을 요청한 사용자가 이 파일을 지울 수 있는지 나타냅니다. 서버가 삭제 때 다시 확인합니다.
  canDelete?: boolean;
}
export interface PaymentDTO {
  id: string;
  kind: string;
  channel: string;
  amount: number;
  state: string;
  confirmedAt: string | null;
}
export interface TimelineDTO {
  id: string;
  from: string | null;
  to: string | null;
  actorName: string;
  reason: string;
  createdAt: string;
}
export interface ShootTimelinePageDTO {
  items: TimelineDTO[];
  nextCursor?: string;
}

export interface PreparationDTO {
  location: {
    area: string;
    meetingPlace: string;
    mapUrl: string | null;
    parkingNote: string;
    parkingUrl: string | null;
  };
  hair: { place: string; time: string; mapUrl: string | null; note: string } | null;
  guides: {
    id: string;
    title: string;
    summary: string;
    body: string;
    url?: string;
    readAt: string | null;
  }[];
  confirmedAt: string | null;
}

export interface AssignmentCandidateDTO {
  directorId: string;
  name: string;
  hiredOn?: string | null;
  skillEligible: boolean;
  available: boolean;
  weeklyLoad: number;
  reason: string;
}

export interface AssignmentOptionsDTO {
  revision: number;
  directorId: string | null;
  candidates: AssignmentCandidateDTO[];
  operators: { id: string; name: string }[];
}

export interface ScheduleDTO {
  attentionAssignments: {
    id: string;
    customerName: string;
    packageName: string;
    reason: 'options_expired' | 'awaiting_confirmation';
    waitingSince: string;
  }[];
  operators?: { id: string; name: string }[];
  directors: { id: string; name: string }[];
  slots: {
    directorId: string;
    date: string;
    time: string;
    state: 'available' | 'reserved' | 'unavailable';
    shootId?: string;
  }[];
  recentAssignments: ShootSummary[];
}

export interface CustomerProfileDTO {
  paymentAmount: number | null;
  kakaoNickname: string;
  marketingConsent: boolean;
  privacyConsent: boolean;
  serviceNotificationConsent: boolean;
}

export interface MessageTemplateDTO {
  key: string;
  title: string;
  body: string;
  active: boolean;
  condition: string;
  auto: boolean;
  solapiTemplateId?: string | null;
  rules?: TemplateRules;
}

export type KakaoDeliveryState =
  'accepted' | 'manually_confirmed' | 'submitting' | 'unknown' | 'retryable' | 'rejected';

export interface ShootMessagesDTO {
  recipient: { name: string; phoneMasked: string };
  items: { id: string; kind: string; body: string; state: string; sendAt: string }[];
  templates: (MessageTemplateDTO & {
    renderedBody: string;
    notificationId: string | null;
    sent: boolean;
    deliveryState: KakaoDeliveryState | null;
    sendUnavailableReason: string | null;
    previewToken: string | null;
    manualVariables: string[];
    missingVariables: string[];
  })[];
}

export interface TemplateRules {
  stages: number[];
  packageIds: string[];
  addonIds: string[];
  roles: StaffRole[];
}

export interface SettingsHistoryEntryDTO {
  id: string;
  settingKey: string;
  action?: string;
  targetName?: string;
  actorName: string;
  createdAt: string;
  previous: unknown;
  next: unknown;
}

export interface PackageItemDTO {
  packageId: string;
  itemId: string;
  inclusionType: 'included' | 'optional';
  quantity: number;
}

export interface OperationsSettingsDTO {
  packageItems?: PackageItemDTO[];
  policy: OperationsPolicy;
  staff: {
    id: string;
    name: string;
    email: string;
    role: StaffRole;
    active: number;
    hiredOn?: string | null;
  }[];
  directorAvailability?: { directorId: string; startsAt: string; endsAt: string }[];
  packages: PackageDTO[];
  addons: AddonDTO[];
  neighborhoods: {
    id: string;
    name: string;
    meetingPlace: string;
    mapUrl: string | null;
    parkingNote: string;
    parkingUrl: string | null;
    hairPlace: string;
    hairMapUrl: string | null;
    curriculum: string;
    active: boolean;
  }[];
  daysOff: { directorId: string; date: string }[];
  campaigns: { id: string; name: string; amount: number; active: number }[];
  preparationGuides: PreparationDTO['guides'];
  directorSkills: { directorId: string; addonId: string }[];
  directorPackageSkills: { directorId: string; packageId: string }[];
}

export interface SettingsSectionsDTO {
  operations: Pick<OperationsSettingsDTO, 'policy' | 'neighborhoods' | 'preparationGuides'>;
  catalog: Pick<
    OperationsSettingsDTO,
    | 'staff'
    | 'packages'
    | 'addons'
    | 'packageItems'
    | 'directorAvailability'
    | 'directorSkills'
    | 'directorPackageSkills'
  >;
}

export type SettingsAction =
  | {
      type: 'director_schedule';
      directorId: string;
      hiredOn: string | null;
      windows: { startsAt: string; endsAt: string }[];
    }
  | { type: 'package_items'; packageId: string; items: Omit<PackageItemDTO, 'packageId'>[] }
  | { type: 'operations_policy'; value: OperationsPolicy }
  | { type: 'neighborhood'; value: OperationsSettingsDTO['neighborhoods'][number] }
  | { type: 'day_off'; directorId: string; date: string; unavailable: boolean }
  | { type: 'package'; value: PackageDTO }
  | { type: 'addon'; value: AddonDTO }
  | { type: 'campaign'; value: OperationsSettingsDTO['campaigns'][number] }
  | { type: 'director_skills'; directorId: string; addonIds: string[]; packageIds?: string[] }
  | { type: 'preparation_guides'; guides: PreparationDTO['guides'] };

export interface ShootDetail extends ShootSummary {
  /** 예약을 열람할 수 있는 직원의 상세 응답에 포함되는 연락처입니다. */
  phone?: string;
  createdAt: string;
  revision?: number;
  tasks?: { id: string; title: string; assignee: string | null; completedAt: string | null }[];
  notices?: { id: string; body: string; createdAt: string }[];
  campaigns?: { id: string; name: string; entered: number }[];
  timeOptions?: { id: string; date: string; time: string; available?: boolean }[];
  confirmedSchedule?: { optionId: string; location: string; confirmedAt: string } | null;
  package: PackageDTO;
  addons: { id: string; name: string; quantity: number; unitPrice: number }[];
  survey: {
    revision?: number;
    answers: Record<string, unknown>;
    pageDone: number[];
    submittedAt: string | null;
    dueAt: string | null;
  } | null;
  plan: {
    concept: string;
    outfits: string;
    note: string;
    sharedAt: string | null;
    referenceImages: AssetDTO[];
  } | null;
  directorId: string | null;
  assignmentCandidates: AssignmentCandidateDTO[];
  preparation: PreparationDTO | null;
  fieldMemo: string;
  fieldChecklist: { checks: string[]; completedAt: string | null };
  profile: CustomerProfileDTO | null;
  uploads: AssetDTO[];
  payments: PaymentDTO[];
  timeline: TimelineDTO[];
  timelineNextCursor?: string;
  notes: {
    id: string;
    text: string;
    createdAt: string;
    authorName: string;
    taskCompletedAt?: string | null;
  }[];
  capabilities: string[];
  outfitPhotosRequired: number;
  outfitDueAt: string | null;
}

export type ShootAction =
  | { type: 'add_task'; title: string }
  | { type: 'complete_task'; taskId: string }
  | { type: 'enter_campaign'; campaignId: string }
  | { type: 'set_staff_schedule'; date: string; time: string; location: string; revision: number }
  | { type: 'confirm_schedule'; optionId: string; location: string; previousOptionId?: string }
  | { type: 'change_status'; status: ShootStatus; reason?: string }
  | { type: 'advance_board_stage'; fromStage: 4 | 5 }
  | { type: 'save_survey'; answers: Record<string, unknown>; pageDone: number[]; submit?: boolean }
  | { type: 'share_plan'; concept: string; outfits: string; note: string }
  | { type: 'save_preparation'; preparation: Omit<PreparationDTO, 'confirmedAt'> }
  | { type: 'mark_preparation_read'; guideId: string }
  | { type: 'confirm_preparation' }
  | {
      type: 'save_field_checklist';
      checks: string[];
      note: string;
    }
  | { type: 'complete_field' }
  | {
      type: 'assign_staff';
      revision?: number;
      directorId?: string;
      csId?: string;
      reason: string;
    }
  | { type: 'note'; text: string }
  | { type: 'cancel'; reason: string };

export type ApiResponse<T> = { data: T } | { error: { code: string; message: string } };

export type CustomerSocialProvider = 'kakao' | 'naver' | 'google';

export interface CustomerSigninOptionsDTO {
  providers: CustomerSocialProvider[];
}

export type CustomerSigninResultDTO =
  { status: 'signed-in'; session: SessionDTO } | { status: 'verify-phone' };

export interface CustomerSignupCodeDTO {
  sent: true;
  expiresAt: string;
  // 로컬 시연 환경에서만 알림톡 대신 화면에 인증번호를 보여줍니다.
  developmentCode?: string;
}

// 휴대전화 인증번호와 함께 회원 가입 동의와 이름을 보냅니다.
export interface CustomerSignupVerifyRequestDTO {
  code: string;
  name: string;
  termsConsent: true;
  privacyConsent: true;
  marketingConsent: boolean;
  /** 이메일 회원가입에서만 보냅니다. */
  email?: string;
  password?: string;
}

export interface CustomerEmailLoginRequestDTO {
  email: string;
  password: string;
}

// 회원 계정 세션을 가장 최근 예약에 연결한 결과입니다. 예약이 없으면 null입니다.
export interface CustomerAccountBookingDTO {
  shootId: string | null;
}
