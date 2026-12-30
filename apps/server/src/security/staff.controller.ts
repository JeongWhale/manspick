// 대표 전용 직원 계정 등록·변경과 세션 회수 경로를 연결합니다.
import { Controller, Get, Param, Post } from '@nestjs/common';
import { RequireRole } from '../http/access.ts';
import { ApiContext } from '../http/context.ts';
import type { RequestContext } from '../http/context.ts';
import { jsonBody, requiredText } from '../http/input.ts';
import { success } from '../http/responses.ts';
import {
  changeStaffAccount,
  changeStaffPhone,
  listStaffAccounts,
  registerStaffAccount,
} from './staff-accounts.ts';

@Controller('api/staff')
@RequireRole('administrator')
export class StaffController {
  @Get()
  async list(@ApiContext() context: RequestContext) {
    return success(await listStaffAccounts(context.env, context.actor));
  }

  @Post()
  async register(@ApiContext() context: RequestContext) {
    const body = await jsonBody(context.request);
    return success(
      await registerStaffAccount(context.request, context.env, context.actor, {
        name: requiredText(body, 'name', 100),
        email: requiredText(body, 'email', 254),
        role: body.role,
        username: body.username,
        password: body.password,
        phone: body.phone,
      }),
      201,
    );
  }

  @Post(':id')
  async update(@ApiContext() context: RequestContext, @Param('id') id: string) {
    const body = await jsonBody(context.request);
    return success(
      await changeStaffAccount(context.request, context.env, context.actor, id, {
        action: 'update',
        version: body.version,
        role: body.role,
        active: body.active,
      }),
    );
  }

  @Post(':id/phone')
  async changePhone(@ApiContext() context: RequestContext, @Param('id') id: string) {
    const body = await jsonBody(context.request);
    return success(
      await changeStaffPhone(context.request, context.env, context.actor, id, {
        version: body.version,
        phone: body.phone,
      }),
    );
  }

  @Post(':id/revoke-sessions')
  async revokeSessions(@ApiContext() context: RequestContext, @Param('id') id: string) {
    const body = await jsonBody(context.request);
    return success(
      await changeStaffAccount(context.request, context.env, context.actor, id, {
        action: 'revoke_sessions',
        version: body.version,
      }),
    );
  }
}
