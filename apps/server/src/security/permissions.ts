// 직원 역할은 운영·관리 권한을 공유하고 고객 요청은 별도로 확인합니다.
import { DomainError } from '@manspick/domain';
import type { StaffRole } from '@manspick/domain';
import type { Actor } from '@manspick/contracts';

const permissions = {
  operate: ['admin', 'staff', 'director'],
  administer: ['admin', 'staff', 'director'],
  direct: ['admin', 'staff', 'director'],
} satisfies Record<string, StaffRole[]>;

export function staffCan(actor: Actor, permission: keyof typeof permissions) {
  return actor.kind === 'staff' && permissions[permission].some((role) => role === actor.role);
}

export function operationAllowed(actor: Actor) {
  return staffCan(actor, 'operate');
}

export function operator(actor: Actor) {
  if (!operationAllowed(actor)) throw new DomainError('FORBIDDEN', '운영 권한이 필요합니다.', 403);
}

export function administrator(actor: Actor) {
  if (!staffCan(actor, 'administer'))
    throw new DomainError('FORBIDDEN', '관리자 권한이 필요합니다.', 403);
}

// 예약 화면의 요청은 촬영 예약에 묶인 고객 세션만 할 수 있습니다.
export function customer(actor: Actor) {
  if (actor.kind !== 'customer')
    throw new DomainError('FORBIDDEN', '고객 본인의 요청만 가능합니다.', 403);
  if (actor.customerId && !actor.shootId)
    throw new DomainError('NO_BOOKING', '연결된 촬영 예약이 없습니다.', 404);
}

// 예약이 없어도 되는 회원 계정 요청은 소셜 가입한 고객 계정 세션만 할 수 있습니다.
export function customerAccount(actor: Actor): asserts actor is Actor & { customerId: string } {
  if (actor.kind !== 'customer' || !actor.customerId)
    throw new DomainError('FORBIDDEN', '회원 로그인이 필요합니다.', 403);
}

export function director(actor: Actor) {
  if (!staffCan(actor, 'direct'))
    throw new DomainError('FORBIDDEN', '촬영 담당 권한이 필요합니다.', 403);
}
