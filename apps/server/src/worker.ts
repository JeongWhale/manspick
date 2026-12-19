// Cloudflare Worker의 요청을 NestJS Node HTTP 서버로 전달합니다.
import { handleRequest } from './runtime/worker-handler.ts';
import type { Env } from './runtime/env.ts';
import { retryBookingLinkNotifications } from './notifications/booking-link.ts';
import { retryStaffNotifications } from './notifications/staff-kakao.ts';
import { sweepOrphanUploads } from './files/storage-sweep.ts';

const worker = {
  fetch: handleRequest,

  scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(retryBookingLinkNotifications(env));
    ctx.waitUntil(retryStaffNotifications(env));
    ctx.waitUntil(sweepOrphanUploads(env));
  },
};
export default worker;
