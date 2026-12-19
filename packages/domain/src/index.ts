// 맨즈픽의 업무 규칙과 타입을 외부에 공개합니다.

export {
  BOARD_STAGE_LABELS,
  STATUS_DEFINITIONS,
  STATUSES,
  STAGE_LABELS,
  statusInfo,
  statusInRange,
} from './status.ts';
export type { ShootStatus } from './status.ts';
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
export {
  CUSTOMER_UPLOAD_KINDS,
  STAFF_UPLOAD_KINDS,
  UPLOAD_LIMITS,
  UPLOAD_MAX_BYTES,
  UPLOAD_RATE_LIMITS,
  uploadLimit,
  uploadLimitText,
} from './uploads.ts';
export type { UploadKind } from './uploads.ts';
