// 직원 세션의 본인 휴무 조회와 날짜별 저장 경로입니다.
import { Controller, Get, Param, Put } from '@nestjs/common';
import { ApiContext, type RequestContext } from '../http/context.ts';
import { jsonBody } from '../http/input.ts';
import { success } from '../http/responses.ts';
import { myDaysOff, setMyDayOff } from './staff-days-off.ts';

@Controller('api/me/days-off')
export class MyDaysOffController {
  @Get()
  async list(@ApiContext() context: RequestContext) {
    const month = new URL(context.request.url).searchParams.get('month') ?? '';
    return success(await myDaysOff(context.env, context.actor, month));
  }

  @Put(':date')
  async set(@ApiContext() context: RequestContext, @Param('date') date: string) {
    return success(
      await setMyDayOff(context.env, context.actor, date, await jsonBody(context.request)),
    );
  }
}
