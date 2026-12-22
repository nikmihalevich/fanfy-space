import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';
import { AdminService } from '@fanfy/backend/admin';
import { readApplicationVersion } from '../application-version.js';
import {
  protectCsrf,
  protectLocalRequest,
  requireSessionSecret,
} from '../access/session-http.js';

function secret(request: Request) {
  protectLocalRequest(request);
  const value = requireSessionSecret(request);
  if (request.method === 'POST') {
    protectCsrf(request, value);
    if (!request.is('application/json'))
      throw new UnprocessableEntityException();
  }
  return value;
}

@Controller('/api/admin')
export class AdminController {
  constructor(@Inject(AdminService) private readonly admin: AdminService) {}
  @Post('query')
  @HttpCode(200)
  query(@Req() req: Request, @Body() body: unknown) {
    return this.admin.query(secret(req), body, readApplicationVersion());
  }
  @Post('change')
  @HttpCode(200)
  update(@Req() req: Request, @Body() body: unknown) {
    return this.admin.update(secret(req), body);
  }
  @Post('reveal')
  @HttpCode(200)
  reveal(@Req() req: Request, @Body() body: unknown) {
    return this.admin.reveal(secret(req), body);
  }
  @Get('dictionary')
  list(@Req() req: Request) {
    return this.admin.list(secret(req));
  }
  @Post('dictionary/page')
  @HttpCode(200)
  page(@Req() req: Request, @Body() body: unknown) {
    return this.admin.list(secret(req), { body });
  }
  @Post('dictionary/preview')
  @HttpCode(200)
  preview(@Req() req: Request, @Body() body: unknown) {
    return this.admin.preview(secret(req), body);
  }
  @Post('dictionary')
  @HttpCode(200)
  change(@Req() req: Request, @Body() body: unknown) {
    return this.admin.change(secret(req), body);
  }
}
