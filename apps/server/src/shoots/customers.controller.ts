// 직원용 고객 검색을 회원가입 순서의 목록 조회에 연결합니다.
import { Controller, Get } from '@nestjs/common';
import { RequireRole } from '../http/access.ts';
import { ApiContext, type RequestContext } from '../http/context.ts';
import { success } from '../http/responses.ts';
import { listCustomers } from './customers.ts';

@Controller('api/customers')
export class CustomersController {
  @RequireRole('operator')
  @Get()
  async list(@ApiContext() context: RequestContext) {
    return success(
      await listCustomers(context.env, context.actor, new URL(context.request.url).searchParams),
    );
  }
}
