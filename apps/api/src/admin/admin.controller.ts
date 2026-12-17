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

@Controller('/api/admin/dictionary')
export class AdminController {
  constructor(@Inject(AdminService) private readonly admin: AdminService) {}
  @Get()
  list(@Req() req: Request) {
    return this.admin.list(secret(req));
  }
  @Post('preview')
  @HttpCode(200)
  preview(@Req() req: Request, @Body() body: unknown) {
    return this.admin.preview(secret(req), body);
  }
  @Post()
  @HttpCode(200)
  change(@Req() req: Request, @Body() body: unknown) {
    return this.admin.change(secret(req), body);
  }
}
