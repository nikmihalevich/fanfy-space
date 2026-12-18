import {
  Controller,
  Get,
  Post,
  Req,
  Res,
  Inject,
  HttpCode,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  AccessError,
  GoogleLogin,
  sessionSecret,
} from '@fanfy/backend/accounts';
import {
  googleStartSchema,
  googleRedirectSchema,
} from '@fanfy/api-contracts/session';
import {
  protectOrigin,
  protectLocalRequest,
  setSessionCookie,
} from './session-http.js';

const cookie = '__Host-fnf_google';
const options = {
  path: '/',
  secure: true,
  httpOnly: true,
  sameSite: 'lax' as const,
};

@Controller('/api/auth/google')
export class GoogleController {
  constructor(@Inject(GoogleLogin) private readonly google: GoogleLogin) {}

  @Post('start')
  @HttpCode(200)
  async start(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    protectOrigin(request);
    const body = googleStartSchema.safeParse(request.body);
    if (!body.success || !request.is('application/json'))
      throw new AccessError('INVALID_REQUEST', 400);
    const { url, browser } = await this.google.start(body.data.returnTo);
    response.cookie(cookie, browser, { ...options, maxAge: 600000 });
    return googleRedirectSchema.parse({ url });
  }

  @Get('callback')
  async callback(@Req() request: Request, @Res() response: Response) {
    protectLocalRequest(request);
    const cookies = (request.headers.cookie ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.startsWith(`${cookie}=`));
    const browser =
      cookies.length === 1 ? cookies[0]?.slice(cookie.length + 1) : null;
    if (!browser || request.method !== 'GET')
      throw new AccessError('INVALID_REQUEST', 400);
    const { secret, returnTo } = await this.google.finish(
      new URL(request.originalUrl, 'http://localhost').search,
      browser,
      sessionSecret(request.headers.cookie),
    );
    response.clearCookie(cookie, options);
    setSessionCookie(response, secret);
    response.redirect(303, returnTo);
  }
}
