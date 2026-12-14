import {
  authenticatedSessionSchema,
  devLoginRequestSchema,
} from '@fanfy/api-contracts/session';
import { AccessError, SessionService } from '@fanfy/backend/accounts';
import {
  exchangeDevLogin,
  readDevLoginConfiguration,
} from '@fanfy/backend/dev-login';
import { InfrastructureService } from '@fanfy/backend/infrastructure';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  protectLocalRequest,
  protectOrigin,
  setSessionCookie,
} from '../access/session-http.js';

@Controller('/api/dev/login')
export class DevLoginController {
  constructor(
    @Inject(InfrastructureService)
    private readonly infrastructure: InfrastructureService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  @Get()
  page(@Req() request: Request, @Res() response: Response) {
    protectLocalRequest(request);
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.redirect(
      303,
      `${readDevLoginConfiguration()!.webOrigin}/dev/login/`,
    );
  }

  @Post()
  @HttpCode(200)
  async exchange(
    @Req() request: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    protectOrigin(request);
    if (!request.is('application/json'))
      throw new AccessError('INVALID_REQUEST', 400);
    const parsed = devLoginRequestSchema.safeParse(body);
    if (!parsed.success) throw new AccessError('INVALID_REQUEST', 400);
    const session = await exchangeDevLogin(
      this.infrastructure.database,
      this.sessions,
      parsed.data.token,
    );
    // Cookie выдаётся только после commit обмена ссылки и создания сессии.
    setSessionCookie(response, session.secret);
    return authenticatedSessionSchema.parse(
      await this.sessions.current(session.secret),
    );
  }
}
