import {
  Controller,
  Get,
  Inject,
  Param,
  Query,
  Req,
  Post,
  Body,
  HttpCode,
} from '@nestjs/common';
import type { Request } from 'express';
import { sessionSecret } from '@fanfy/backend/accounts';
import { SalesService } from '@fanfy/backend/sales';
import {
  protectLocalRequest,
  protectCsrf,
  requireSessionSecret,
} from '../access/session-http.js';

@Controller('/api')
export class TestPaymentController {
  constructor(@Inject(SalesService) private readonly sales: SalesService) {}
  @Post('sales/test-payment')
  @HttpCode(200)
  payment(@Req() req: Request, @Body() body: unknown) {
    const secret = requireSessionSecret(req);
    protectCsrf(req, secret);
    return this.sales.payment(secret, body);
  }
}

@Controller('/api')
export class SalesController {
  constructor(@Inject(SalesService) private readonly sales: SalesService) {}

  @Post('sales/quote')
  @HttpCode(200)
  quote(@Req() req: Request, @Body() body: unknown) {
    const secret = requireSessionSecret(req);
    protectCsrf(req, secret);
    return this.sales.quote(secret, body);
  }
  @Post('sales/redeem')
  @HttpCode(200)
  redeem(@Req() req: Request, @Body() body: unknown) {
    const secret = requireSessionSecret(req);
    protectCsrf(req, secret);
    return this.sales.redeem(secret, body);
  }

  @Get('sales/store')
  store(@Req() req: Request, @Query('preference') preference?: string) {
    protectLocalRequest(req);
    return this.sales.store(sessionSecret(req.headers.cookie), preference);
  }
  @Get('sales/access')
  access(@Req() req: Request) {
    protectLocalRequest(req);
    return this.sales.access(sessionSecret(req.headers.cookie));
  }

  @Get('me/orders')
  history(@Req() req: Request, @Query('cursor') cursor?: string) {
    protectLocalRequest(req);
    return this.sales.history(requireSessionSecret(req), cursor);
  }

  @Get('me/orders/:id')
  own(@Req() req: Request, @Param('id') id: string) {
    protectLocalRequest(req);
    return this.sales.order(requireSessionSecret(req), id, false);
  }

  @Get('admin/orders/:id')
  support(@Req() req: Request, @Param('id') id: string) {
    protectLocalRequest(req);
    return this.sales.order(requireSessionSecret(req), id, true);
  }
}
