import {
  accountSchema,
  sessionResponseSchema,
} from '@fanfy/api-contracts/session';
import {
  AccessError,
  SessionService,
  sessionSecret,
} from '@fanfy/backend/accounts';
import {
  Controller,
  Get,
  Post,
  HttpCode,
  Inject,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  clearSessionCookie,
  protectCsrf,
  protectLocalRequest,
  requireSessionSecret,
} from './session-http.js';

@Controller('/api')
export class SessionController {
  constructor(
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  @Get('/session')
  async current(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    protectLocalRequest(request);
    const session = await this.sessions.current(
      sessionSecret(request.headers.cookie),
    );
    if (!session && request.headers.cookie?.includes('fnf_session='))
      clearSessionCookie(response);
    return sessionResponseSchema.parse(
      session ?? { account: null, csrfToken: null, expiresAt: null },
    );
  }

  @Get('/me')
  async me(@Req() request: Request) {
    protectLocalRequest(request);
    const session = await this.sessions.current(requireSessionSecret(request));
    if (!session) throw new AccessError('AUTHENTICATION_REQUIRED', 401);
    return accountSchema.parse(session.account);
  }

  @Post('/logout')
  @HttpCode(204)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const secret = requireSessionSecret(request);
    protectCsrf(request, secret);
    // Повтор выхода с прежним ключом безопасен, но всё ещё требует Origin/CSRF.
    await this.sessions.revoke(secret);
    clearSessionCookie(response);
  }
}
