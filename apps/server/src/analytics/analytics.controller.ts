// 공개 이벤트 수집과 관리자 전용 지표 조회를 분리합니다.
import { Controller, Get, Post } from '@nestjs/common';
import { Public, RequireRole } from '../http/access.ts';
import { ApiContext } from '../http/context.ts';
import type { RequestContext } from '../http/context.ts';
import { jsonBody } from '../http/input.ts';
import { success } from '../http/responses.ts';
import { metrics, operationsMetrics, recordEvent } from './analytics.ts';
import { DomainError } from '@manspick/domain';
import { landingComparison } from './landing-comparison.ts';

@Controller('api/analytics')
export class AnalyticsController {
  @Public()
  @Post('events')
  async record(@ApiContext() context: RequestContext) {
    await recordEvent(context.env, context.request, await jsonBody(context.request));
    return success({ accepted: true }, 202);
  }

  @RequireRole('administrator')
  @Get('metrics')
  async report(@ApiContext() context: RequestContext) {
    const query = new URL(context.request.url).searchParams;
    const days = query.get('days');
    if (days === null && !query.has('device')) return success(await metrics(context.env));
    const device = query.get('device') ?? 'all';
    if (
      (days !== '7' && days !== '30') ||
      (device !== 'all' && device !== 'mobile' && device !== 'desktop')
    )
      throw new DomainError('INVALID_PERIOD', '조회 기간과 기기를 확인해주세요.');
    const [operations, comparison] = await Promise.all([
      operationsMetrics(context.env),
      landingComparison(context.env, days === '7' ? 7 : 30, device),
    ]);
    return success({ ...operations, comparison });
  }
}
