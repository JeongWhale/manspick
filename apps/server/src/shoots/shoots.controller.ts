// 로그인한 사용자의 촬영 조회·안내·업무 명령을 해당 업무 함수에 연결합니다.
import { Controller, Get, Param, Post } from '@nestjs/common';
import {
  completeShootMessage,
  previewShootMessage,
  sendShootMessage,
  shootMessages,
} from '../activity/shoot-messages.ts';
import { RequireRole } from '../http/access.ts';
import { ApiContext } from '../http/context.ts';
import type { RequestContext } from '../http/context.ts';
import { jsonBody } from '../http/input.ts';
import { success } from '../http/responses.ts';
import { act } from './actions.ts';
import { customerPreview, previewCustomer } from './customer-preview.ts';
import { download } from '../files/uploads.ts';
import { staffScheduleCalendar } from './staff-schedule.ts';
import { assignmentOptions } from './assignment.ts';
import { accessibleShoot } from './access.ts';
import { customerBookingHistory, shootTimelinePage } from './history.ts';
import { listBoardShoots, listShoots, shootDetail } from './queries.ts';

@Controller('api/shoots')
export class ShootsController {
  @RequireRole('operator')
  @Get(':shootId/customer-preview/photos/:uploadId')
  async previewPhoto(
    @ApiContext() context: RequestContext,
    @Param('shootId') shootId: string,
    @Param('uploadId') uploadId: string,
  ) {
    const actor = await previewCustomer(context.request, context.env, context.actor, shootId);
    return download(context.request, context.env, actor, uploadId);
  }

  @RequireRole('operator')
  @Get(':shootId/customer-preview')
  async customerPreview(@ApiContext() context: RequestContext, @Param('shootId') shootId: string) {
    return success(await customerPreview(context.request, context.env, context.actor, shootId));
  }

  @Get(':shootId/messages')
  async messages(@ApiContext() context: RequestContext, @Param('shootId') shootId: string) {
    return success(await shootMessages(context.env, context.actor, shootId));
  }

  @Post(':shootId/messages/:templateKey/complete')
  async completeMessage(
    @ApiContext() context: RequestContext,
    @Param('shootId') shootId: string,
    @Param('templateKey') templateKey: string,
  ) {
    const body = context.request.body ? await jsonBody(context.request) : {};
    return success(
      await completeShootMessage(context.env, context.actor, shootId, templateKey, body.variables),
    );
  }

  @RequireRole('operator')
  @Post(':shootId/messages/:templateKey/preview')
  async previewMessage(
    @ApiContext() context: RequestContext,
    @Param('shootId') shootId: string,
    @Param('templateKey') key: string,
  ) {
    const body = await jsonBody(context.request);
    return success(
      await previewShootMessage(context.env, context.actor, shootId, key, body.variables),
    );
  }

  @RequireRole('operator')
  @Post(':shootId/messages/:templateKey/send')
  async sendMessage(
    @ApiContext() context: RequestContext,
    @Param('shootId') shootId: string,
    @Param('templateKey') key: string,
  ) {
    return success(
      await sendShootMessage(
        context.env,
        context.actor,
        shootId,
        key,
        await jsonBody(context.request),
      ),
    );
  }

  @Get()
  async list(@ApiContext() context: RequestContext) {
    const query = new URL(context.request.url).searchParams;
    return success(
      await listShoots(context.env, context.actor, query.get('includeCancelled') === 'true', {
        cursor: query.get('cursor') ?? undefined,
        search: query.get('q') ?? '',
        packageId: query.get('packageId') ?? undefined,
        shootDate: query.get('shootDate') ?? undefined,
        includePackages: query.get('includePackages') === 'true',
        distinctCustomers: query.get('distinctCustomers') === 'true',
        pageSize: query.has('limit') ? Number(query.get('limit')) : undefined,
        group: query.get('group') ?? undefined,
        mine: query.get('mine') === 'true',
      }),
    );
  }

  @RequireRole('operator')
  @Get('board')
  async board(@ApiContext() context: RequestContext) {
    return success(
      await listBoardShoots(context.env, context.actor, new URL(context.request.url).searchParams),
    );
  }

  @RequireRole('operator')
  @Get(':shootId/customer-bookings')
  async customerBookings(@ApiContext() context: RequestContext, @Param('shootId') shootId: string) {
    return success(
      await customerBookingHistory(
        context.env,
        context.actor,
        shootId,
        new URL(context.request.url).searchParams,
      ),
    );
  }

  @RequireRole('operator')
  @Get(':shootId/timeline')
  async timeline(@ApiContext() context: RequestContext, @Param('shootId') shootId: string) {
    const shoot = await accessibleShoot(context.env, context.actor, shootId);
    return success(
      await shootTimelinePage(
        context.env,
        shoot,
        new URL(context.request.url).searchParams.get('cursor'),
      ),
    );
  }

  @RequireRole('operator')
  @Get(':shootId/schedule-calendar')
  async scheduleCalendar(@ApiContext() context: RequestContext, @Param('shootId') shootId: string) {
    return success(await staffScheduleCalendar(context.env, context.actor, shootId));
  }

  @RequireRole('operator')
  @Get(':shootId/assignment-options')
  async assignmentOptions(
    @ApiContext() context: RequestContext,
    @Param('shootId') shootId: string,
  ) {
    return success(await assignmentOptions(context.env, context.actor, shootId));
  }

  @Get(':shootId')
  async detail(@ApiContext() context: RequestContext, @Param('shootId') shootId: string) {
    return success(
      await shootDetail(
        context.env,
        context.actor,
        shootId,
        new URL(context.request.url).searchParams.get('assignment') !== 'deferred',
      ),
    );
  }

  @Post(':shootId/actions')
  async action(@ApiContext() context: RequestContext, @Param('shootId') shootId: string) {
    const body = await jsonBody(context.request);
    return success(
      await act(
        context.env,
        context.actor,
        shootId,
        body,
        new URL(context.request.url).searchParams.get('assignment') !== 'deferred',
      ),
    );
  }
}
