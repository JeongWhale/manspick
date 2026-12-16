// 공개 랜딩의 결제창 요청과 결제사 통보를 예약 접수와 독립적으로 처리합니다.
import { Controller, Get, Post } from '@nestjs/common';
import { DomainError } from '@manspick/domain';
import { Public } from '../http/access.ts';
import { ApiContext, type RequestContext } from '../http/context.ts';
import { success } from '../http/responses.ts';
import {
  issueLandingCheckout,
  landingPaymentProviders,
  landingViewer,
} from './landing-checkout.ts';
import { acceptLandingNotification } from './landing-notification.ts';
import { acceptKovanNotification, kovanReturn } from './kovan-notification.ts';

function requireLanding(request: Request) {
  if (request.headers.get('X-Manspick-Surface') !== 'landing')
    throw new DomainError('FORBIDDEN', '랜딩 사이트에서만 사용할 수 있습니다.', 403);
}

@Public()
@Controller('api/pay')
export class LandingPaymentController {
  @Get('providers')
  providers(@ApiContext() { request, env }: RequestContext) {
    requireLanding(request);
    return success(landingPaymentProviders(env));
  }

  // 상단바 로그인 상태와 결제 화면의 회원 정보 자동 채움에 씁니다. 로그인하지 않았어도 오류 없이 응답합니다.
  @Get('viewer')
  async viewer(@ApiContext() { request, env }: RequestContext) {
    requireLanding(request);
    return success(await landingViewer(request, env));
  }

  @Post('checkout')
  async checkout(@ApiContext() { request, env }: RequestContext) {
    requireLanding(request);
    return success(await issueLandingCheckout(request, env));
  }

  @Post('notify')
  async notify(@ApiContext() { request, env }: RequestContext) {
    requireLanding(request);
    await acceptLandingNotification(request, env);
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  }

  @Post('kovan-notify')
  async notifyKovan(@ApiContext() { request, env }: RequestContext) {
    requireLanding(request);
    await acceptKovanNotification(request, env);
    return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  }

  @Post('kovan-return')
  async returnKovan(@ApiContext() { request, env }: RequestContext) {
    requireLanding(request);
    return kovanReturn(request, env);
  }
}
