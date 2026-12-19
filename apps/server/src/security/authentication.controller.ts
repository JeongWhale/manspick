// 고객·직원 인증, 로컬 시연과 세션 경로를 기존 인증 업무에 연결합니다.
import { Controller, Get, Param, Post } from '@nestjs/common';
import { Public } from '../http/access.ts';
import { ApiContext } from '../http/context.ts';
import type { RequestContext } from '../http/context.ts';
import { jsonBody, requiredText } from '../http/input.ts';
import { success } from '../http/responses.ts';
import { demoData } from '../runtime/demo.ts';
import { issueCustomerLink } from './customer-link.ts';
import { customerLogin, demoCustomerLogin } from './customer-login.ts';
import { customerLinkEnvironment } from './workspace-customer.ts';
import { beginSocial, finishSocial, socialOptions } from './customer-social.ts';
import {
  accountBooking,
  beginEmailSignup,
  beginSignin,
  emailLogin,
  finishSignin,
  sendSignupCode,
  signinOptions,
  verifySignupCode,
} from './customer-signup.ts';
import { first } from '../database/statements.ts';
import { hash } from './crypto.ts';
import { customer } from './permissions.ts';
import { clearStaffCookie, logout } from './sessions.ts';
import {
  confirmStaffLogin,
  changeOwnPassword,
  demoLogin,
  passwordLogin,
  requestStaffLogin,
  staffLoginOptions,
} from './staff-login.ts';

@Controller('api')
export class AuthenticationController {
  @Get('auth/customer/social')
  async social(@ApiContext() context: RequestContext) {
    return success(await socialOptions(context.request, context.env, context.actor));
  }

  @Post('auth/customer/resume')
  async resume(@ApiContext() context: RequestContext) {
    customer(context.actor);
    const token = requiredText(await jsonBody(context.request), 'token', 200);
    const match = await first(
      context.env,
      'SELECT 1 FROM shoots WHERE id=? AND access_token_hash=?',
      context.actor.id,
      await hash(token),
    );
    return success({ shootId: match ? context.actor.id : null });
  }

  @Post('auth/customer/social/:provider/start')
  async begin(@ApiContext() context: RequestContext, @Param('provider') provider: string) {
    return success(await beginSocial(context.request, context.env, context.actor, provider));
  }

  @Post('auth/customer/social/:provider/finish')
  async finish(@ApiContext() context: RequestContext, @Param('provider') provider: string) {
    const body = await jsonBody(context.request);
    return success(
      await finishSocial(
        context.request,
        context.env,
        context.actor,
        provider,
        requiredText(body, 'state', 128),
        requiredText(body, 'code', 4096),
      ),
    );
  }

  @Public()
  @Get('auth/customer/signin')
  signinOptions(@ApiContext() context: RequestContext) {
    return success(signinOptions(context.env));
  }

  @Public()
  @Post('auth/customer/signin/:provider/start')
  async beginSignin(@ApiContext() context: RequestContext, @Param('provider') provider: string) {
    const result = await beginSignin(context.request, context.env, provider);
    return success(result.data, 200, result.cookies);
  }

  @Public()
  @Post('auth/customer/signin/:provider/finish')
  async finishSignin(@ApiContext() context: RequestContext, @Param('provider') provider: string) {
    const body = await jsonBody(context.request);
    const result = await finishSignin(
      context.request,
      context.env,
      provider,
      requiredText(body, 'state', 128),
      requiredText(body, 'code', 4096),
    );
    return success(result.data, 200, result.cookies);
  }

  @Public()
  @Post('auth/customer/signup/code')
  async signupCode(@ApiContext() context: RequestContext) {
    const body = await jsonBody(context.request);
    return success(
      await sendSignupCode(context.request, context.env, requiredText(body, 'phone', 20)),
    );
  }

  @Public()
  @Post('auth/customer/signup/verify')
  async signupVerify(@ApiContext() context: RequestContext) {
    const body = await jsonBody(context.request);
    const result = await verifySignupCode(context.request, context.env, {
      code: requiredText(body, 'code', 6),
      name: requiredText(body, 'name', 40),
      termsConsent: body.termsConsent === true,
      privacyConsent: body.privacyConsent === true,
      marketingConsent: body.marketingConsent === true,
      ...(typeof body.email === 'string' && { email: body.email }),
      ...(typeof body.password === 'string' && { password: body.password }),
    });
    return success(result.data, 200, result.cookies);
  }

  @Public()
  @Post('auth/customer/signup/email')
  async beginEmailSignup(@ApiContext() context: RequestContext) {
    const result = await beginEmailSignup(context.request, context.env);
    return success(result.data, 200, result.cookies);
  }

  @Public()
  @Post('auth/customer/login')
  async emailLogin(@ApiContext() context: RequestContext) {
    const body = await jsonBody(context.request);
    const result = await emailLogin(context.request, context.env, body.email, body.password);
    return success(result.data, 200, result.cookies);
  }

  @Post('auth/customer/booking')
  async accountBooking(@ApiContext() context: RequestContext) {
    const result = await accountBooking(context.request, context.env, context.actor);
    return success(result.data, 200, result.cookies);
  }

  @Public()
  @Get('auth/staff/options')
  async options(@ApiContext() context: RequestContext) {
    return success(await staffLoginOptions(context.request, context.env));
  }

  @Public()
  @Post('auth/staff/login')
  async staffPasswordLogin(@ApiContext() context: RequestContext) {
    const body = await jsonBody(context.request);
    const result = await passwordLogin(context.request, context.env, body.username, body.password);
    return success(result.data, 200, [result.cookie]);
  }

  @Post('auth/staff/password')
  async changePassword(@ApiContext() context: RequestContext) {
    const body = await jsonBody(context.request);
    await changeOwnPassword(
      context.request,
      context.env,
      context.actor,
      body.currentPassword,
      body.newPassword,
    );
    return success({ ok: true }, 200, [clearStaffCookie(context.request)]);
  }

  @Public()
  @Post('auth/staff/request')
  async requestStaffLogin(@ApiContext() context: RequestContext) {
    const body = await jsonBody(context.request);
    return success(
      await requestStaffLogin(context.request, context.env, requiredText(body, 'email', 254)),
      202,
    );
  }

  @Public()
  @Post('auth/staff/confirm')
  async confirmStaffLogin(@ApiContext() context: RequestContext) {
    const body = await jsonBody(context.request);
    const result = await confirmStaffLogin(
      context.request,
      context.env,
      requiredText(body, 'token', 200),
    );
    return success(result.data, 200, [result.cookie]);
  }

  @Public()
  @Post('auth/customer/demo')
  async demoCustomer(@ApiContext() context: RequestContext) {
    const body = await jsonBody(context.request);
    const result = await demoCustomerLogin(
      context.request,
      context.env,
      requiredText(body, 'last4', 4),
    );
    return success(result.data, 200, [result.cookie]);
  }

  @Public()
  @Post('auth/customer')
  async customerLogin(@ApiContext() context: RequestContext) {
    const body = await jsonBody(context.request);
    const token = requiredText(body, 'token', 200);
    const result = await customerLogin(
      context.request,
      await customerLinkEnvironment(context.request, context.env, token),
      token,
      requiredText(body, 'last4', 4),
    );
    return success(result.data, 200, [result.cookie]);
  }

  @Public()
  @Post('demo/session')
  async demoLogin(@ApiContext() context: RequestContext) {
    const body = await jsonBody(context.request);
    const result = await demoLogin(
      context.request,
      context.env,
      requiredText(body, 'role', 20),
      body.directorId === undefined ? undefined : requiredText(body, 'directorId', 80),
    );
    return success(result.data, 200, [result.cookie]);
  }

  @Public()
  @Post('auth/logout')
  async logout(@ApiContext() context: RequestContext) {
    return success({ ok: true }, 200, await logout(context.request, context.env));
  }

  @Public()
  @Get('demo')
  async demo(@ApiContext() context: RequestContext) {
    return success(await demoData(context.request, context.env));
  }

  @Post('auth/customer-link/:shootId')
  async customerLink(@ApiContext() context: RequestContext, @Param('shootId') shootId: string) {
    return success(await issueCustomerLink(context.request, context.env, context.actor, shootId));
  }

  @Get('session')
  session(@ApiContext() context: RequestContext) {
    const { actor } = context;
    return success({
      actor,
      ...(actor.kind === 'staff' &&
        context.env.STAFF_WORKSPACE && { staffWorkspace: context.env.STAFF_WORKSPACE }),
      ...(actor.shootId ? { shootId: actor.shootId } : {}),
    });
  }
}
