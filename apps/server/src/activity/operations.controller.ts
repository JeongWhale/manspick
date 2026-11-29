// 운영자 일정·알림·안내와 관리자 설정 경로에 역할 제한을 연결합니다.
import { Controller, Get, Param, Post } from '@nestjs/common';
import { RequireRole } from '../http/access.ts';
import { ApiContext } from '../http/context.ts';
import type { RequestContext } from '../http/context.ts';
import { jsonBody } from '../http/input.ts';
import { success } from '../http/responses.ts';
import { saveSettingsSection, updateSettings } from '../settings/commands.ts';
import { settingsHistory } from '../settings/history.ts';
import { readSettingsSection, settings } from '../settings/queries.ts';
import { schedule } from '../shoots/schedule.ts';
import { completeNotification, saveTemplate, templates } from './commands.ts';
import { followups, listCampaigns } from './followups.ts';
import { listNotifications } from './queries.ts';
import { DomainError } from '@manspick/domain';
import { rows } from '../database/statements.ts';
import { staffKakaoActivationTime } from '../notifications/staff-kakao.ts';

@Controller('api')
export class OperationsController {
  @Get('staff/inbox')
  async staffInbox(@ApiContext() context: RequestContext) {
    if (context.actor.kind !== 'staff')
      throw new DomainError('FORBIDDEN', '직원 계정이 필요합니다.', 403);
    const start = staffKakaoActivationTime(context.env);
    return success({
      items: await rows(
        context.env,
        `SELECT id,booking_id AS bookingId,kind,body,status,created_at AS createdAt,
         CASE WHEN delivery_due_at IS NOT NULL AND unixepoch(created_at)>=? THEN 1 ELSE 0 END AS deliveryQueued
         FROM staff_notifications WHERE staff_id=? ORDER BY created_at DESC,id DESC LIMIT 100`,
        start,
        context.actor.id,
      ),
      externalMessages: start !== null && start <= Date.now() / 1000,
    });
  }

  @RequireRole('operator')
  @Get('notifications')
  async notifications(@ApiContext() context: RequestContext) {
    return success(await listNotifications(context.env, context.actor));
  }

  @RequireRole('administrator')
  @Get('settings')
  async settings(@ApiContext() context: RequestContext) {
    return success(await settings(context.env, context.actor));
  }

  @RequireRole('administrator')
  @Get('settings/history')
  async settingsHistory(@ApiContext() context: RequestContext) {
    return success(await settingsHistory(context.env, context.actor));
  }

  @RequireRole('administrator')
  @Post('settings')
  async updateSettings(@ApiContext() context: RequestContext) {
    return success(
      await updateSettings(context.env, context.actor, await jsonBody(context.request)),
    );
  }

  @RequireRole('administrator')
  @Get('settings/:section')
  async settingsSection(@ApiContext() context: RequestContext, @Param('section') section: string) {
    return success(await readSettingsSection(context.env, context.actor, section));
  }

  @RequireRole('administrator')
  @Post('settings/:section')
  async saveSection(@ApiContext() context: RequestContext, @Param('section') section: string) {
    return success(
      await saveSettingsSection(
        context.env,
        context.actor,
        section,
        await jsonBody(context.request),
      ),
    );
  }

  @RequireRole('operator')
  @Get('schedule')
  async schedule(@ApiContext() context: RequestContext) {
    return success(
      await schedule(
        context.env,
        context.actor,
        new URL(context.request.url).searchParams.get('week') ?? '',
      ),
    );
  }

  @RequireRole('operator')
  @Get('templates')
  async templates(@ApiContext() context: RequestContext) {
    return success(await templates(context.env, context.actor));
  }

  @RequireRole('administrator')
  @Post('templates/:key')
  async saveTemplate(@ApiContext() context: RequestContext, @Param('key') key: string) {
    return success(
      await saveTemplate(context.env, context.actor, key, await jsonBody(context.request)),
    );
  }

  @RequireRole('operator')
  @Post('notifications/:id/complete')
  async completeNotification(@ApiContext() context: RequestContext, @Param('id') id: string) {
    return success(await completeNotification(context.env, context.actor, id));
  }

  @RequireRole('operator')
  @Get('campaigns')
  async campaigns(@ApiContext() context: RequestContext) {
    return success(await listCampaigns(context.env, context.actor));
  }

  @RequireRole('operator')
  @Get('followups')
  async followups(@ApiContext() context: RequestContext) {
    return success(await followups(context.env, context.actor));
  }
}
