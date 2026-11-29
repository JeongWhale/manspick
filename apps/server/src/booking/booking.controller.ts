// 공개 상품과 예약 가능 일정, 신규 예약 접수 경로를 연결합니다.
import { Controller, Get, Param, Post, Put } from '@nestjs/common';
import { Public, RequireRole } from '../http/access.ts';
import { DomainError } from '@manspick/domain';
import { ApiContext } from '../http/context.ts';
import type { RequestContext } from '../http/context.ts';
import { jsonBody } from '../http/input.ts';
import { success } from '../http/responses.ts';
import { testCheckoutEnabled } from '../runtime/env.ts';
import { calendar } from './calendar.ts';
import { catalog } from './catalog.ts';
import { start } from './start.ts';
import { replaceTimeOptions, replacementCalendar } from './replace-time-options.ts';

@Controller('api')
export class BookingController {
  @Get('bookings/:id/time-options/availability')
  async replacementCalendar(@ApiContext() context: RequestContext, @Param('id') id: string) {
    return success(await replacementCalendar(context.env, context.actor, id));
  }

  @Put('bookings/:id/time-options')
  async replaceTimeOptions(@ApiContext() context: RequestContext, @Param('id') id: string) {
    return success(
      await replaceTimeOptions(context.env, context.actor, id, await jsonBody(context.request)),
    );
  }

  @Public()
  @Get('catalog')
  async catalog(@ApiContext() context: RequestContext) {
    return success({
      ...(await catalog(context.env)),
      testCheckoutEnabled: testCheckoutEnabled(context.request, context.env),
    });
  }

  @Public()
  @Get(['availability', 'calendar'])
  async calendar(@ApiContext() context: RequestContext) {
    const query = new URL(context.request.url).searchParams;
    return success(
      await calendar(
        context.env,
        query.get('packageId') ?? 'one',
        query.get('shopping') === 'true',
        (query.get('addons') ?? '').split(',').filter(Boolean),
      ),
    );
  }

  @Public()
  @Post('bookings')
  async create(@ApiContext() context: RequestContext) {
    return this.createBooking(context);
  }

  @RequireRole('operator')
  @Post('staff/bookings')
  async register(@ApiContext() context: RequestContext) {
    return this.createBooking(context, context.actor);
  }

  private async createBooking(context: RequestContext, registeredBy?: RequestContext['actor']) {
    const body = await jsonBody(context.request);
    if (!Array.isArray(body.timeOptions) || typeof body.paymentChannel !== 'string')
      throw new DomainError('INVALID_BOOKING', '희망 일정과 결제 경로를 선택해주세요.');
    return success(await start(context.request, context.env, body, registeredBy), 201);
  }

  @Public()
  @Post('start')
  async start(@ApiContext() context: RequestContext) {
    return success(await start(context.request, context.env, await jsonBody(context.request)), 201);
  }
}
