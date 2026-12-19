// 맨즈픽의 업무 규칙과 타입을 외부에 공개합니다.

export { STATUS_DEFINITIONS, STATUSES, statusInfo, statusInRange } from './status.ts';
export type { ShootStatus } from './status.ts';
export {
  SHOOT_STAGES,
  STAFF_STAGES,
  STAFF_STAGE_LABELS,
  BOARD_STAGE_LABELS,
  CUSTOMER_STAGE_LABELS,
  staffStageOf,
  customerStageOf,
} from './stages.ts';
export type { ShootStageKey, StaffStage, CustomerStage } from './stages.ts';
export { isStaffRole } from './staff.ts';
export type { StaffRole } from './staff.ts';
export { DomainError } from './errors.ts';
export { assertTransition } from './transitions.ts';
export { SLOT_TIMES, requiredSlots, validateBookingDate } from './booking.ts';
export { requiredOutfitPhotos, deadline } from './preparation.ts';
export { surveyIssues, canEditSurvey, currentSurveyAnswers } from './survey.ts';
export type { SurveyIssue } from './survey.ts';
export { koreaDate, datePlusDays } from './dates.ts';
export { DEFAULT_OPERATIONS_POLICY, validateOperationsPolicy } from './operations-policy.ts';
export type { OperationsPolicy } from './operations-policy.ts';
export {
  defaultPackageRules,
  defaultAddonRules,
  normalizedPackageLabel,
  resolveCatalogPackage,
  addonQuantityLimit,
  validateCatalogQuantities,
  additionalDifficultyWeight,
} from './catalog.ts';
export type { PackageRules, AddonRules } from './catalog.ts';
export {
  landingPackages,
  landingAddons,
  buildLandingOrder,
  parseLandingOrderCode,
} from './landing-order.ts';
export type { LandingSelection, LandingOrder } from './landing-order.ts';
export { landingSectionLabels, landingTargetLabels } from './landing-analytics.ts';
