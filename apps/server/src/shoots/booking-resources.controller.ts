// 예약별 고객 진행 상황·설문과 직원 메모 HTTP 요청을 연결합니다.
import { Controller, Get, Param, Post, Put } from '@nestjs/common';
import { RequireRole } from '../http/access.ts';
import { ApiContext, type RequestContext } from '../http/context.ts';
import { jsonBody } from '../http/input.ts';
import { success } from '../http/responses.ts';
import {
  assignBooking,
  bookingOverview,
  bookingSurvey,
  confirmBooking,
  saveBookingNote,
  saveBookingSurvey,
} from './booking-resources.ts';

@Controller('api/bookings/:id')
export class BookingResourcesController {
  @RequireRole('operator')
  @Post('assignments')
  async assign(@ApiContext() ctx: RequestContext, @Param('id') id: string) {
    return success(
      await assignBooking(
        ctx.env,
        ctx.actor,
        id,
        await jsonBody(ctx.request),
        new URL(ctx.request.url).searchParams.get('candidates') === 'true',
      ),
    );
  }

  @Get('overview')
  async overview(@ApiContext() ctx: RequestContext, @Param('id') id: string) {
    return success(await bookingOverview(ctx.env, ctx.actor, id));
  }

  @Get('survey')
  async survey(@ApiContext() ctx: RequestContext, @Param('id') id: string) {
    return success(await bookingSurvey(ctx.env, ctx.actor, id));
  }

  @Put('survey')
  async save(@ApiContext() ctx: RequestContext, @Param('id') id: string) {
    return success(
      await saveBookingSurvey(ctx.env, ctx.actor, id, await jsonBody(ctx.request), false),
    );
  }

  @Post('survey/submit')
  async submit(@ApiContext() ctx: RequestContext, @Param('id') id: string) {
    return success(
      await saveBookingSurvey(ctx.env, ctx.actor, id, await jsonBody(ctx.request), true),
    );
  }

  @Post('notes')
  async note(@ApiContext() ctx: RequestContext, @Param('id') id: string) {
    return success(
      await saveBookingNote(
        ctx.env,
        ctx.actor,
        id,
        ctx.request.headers.get('Idempotency-Key'),
        await jsonBody(ctx.request),
      ),
    );
  }

  @Put('confirmation')
  async confirm(@ApiContext() ctx: RequestContext, @Param('id') id: string) {
    return success(await confirmBooking(ctx.env, ctx.actor, id, await jsonBody(ctx.request)));
  }
}
