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

export function customer(actor: Actor) {
  if (actor.kind !== 'customer')
    throw new DomainError('FORBIDDEN', '고객 본인의 요청만 가능합니다.', 403);
}

export function director(actor: Actor) {
  if (!staffCan(actor, 'direct'))
    throw new DomainError('FORBIDDEN', '촬영 담당 권한이 필요합니다.', 403);
}
