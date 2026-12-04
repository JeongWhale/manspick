// 직원의 촬영 접근을 먼저 확인하고 같은 예약에 대한 고객용 조회 결과를 반환합니다.
import { DomainError } from '@manspick/domain';
import type { Actor, CustomerPreviewDTO } from '@manspick/contracts';
import { appOrigin, localDemo } from '../runtime/env.ts';
import type { Env } from '../runtime/env.ts';
import { operator } from '../security/permissions.ts';
import { accessibleShoot } from './access.ts';
import { bookingOverview } from './booking-resources.ts';
import { shootDetail } from './queries.ts';

export async function previewCustomer(
  request: Request,
  env: Env,
  staff: Actor,
  shootId: string,
): Promise<Actor> {
  operator(staff);
  if (request.headers.get('X-Manspick-Surface') !== 'admin')
    throw new DomainError('FORBIDDEN', '운영 앱에서 미리보기를 열어주세요.', 403);
  const booking = await accessibleShoot(env, staff, shootId);
  return { kind: 'customer', role: 'customer', id: shootId, shootId, name: booking.customer_name };
}

export async function customerPreview(
  request: Request,
  env: Env,
  staff: Actor,
  shootId: string,
): Promise<CustomerPreviewDTO> {
  const customer = await previewCustomer(request, env, staff, shootId);
  const local = localDemo(request, env);
  const customerOrigin = local
    ? new URL(`http://${new URL(request.url).hostname}:3001`).origin
    : appOrigin(env.CUSTOMER_APP_ORIGIN);
  if (!customerOrigin)
    throw new DomainError('PREVIEW_UNAVAILABLE', '고객 앱 주소를 확인해주세요.', 503);
  const [overview, shoot] = await Promise.all([
    bookingOverview(env, customer, shootId),
    shootDetail(env, customer, shootId, false),
  ]);
  return {
    customerOrigin,
    overview,
    shoot: { ...shoot, plan: shoot.plan?.sharedAt ? shoot.plan : null, capabilities: [] },
  };
}
