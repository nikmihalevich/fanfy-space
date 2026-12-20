import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthoringError, AuthoringService } from '@fanfy/backend/authoring';
import {
  protectCsrf,
  protectLocalRequest,
  requireSessionSecret,
} from '../access/session-http.js';

const uuid = (value: unknown) => {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) throw new AuthoringError('VALIDATION_FAILED', 422);
  return parsed.data.toLowerCase();
};

@Controller('/api')
export class AuthoringController {
  constructor(
    @Inject(AuthoringService) private readonly authoring: AuthoringService,
  ) {}

  private secret(request: Request, mutation = false) {
    protectLocalRequest(request);
    const secret = requireSessionSecret(request);
    if (mutation) {
      protectCsrf(request, secret);
      if (request.get('content-type')?.split(';')[0] !== 'application/json')
        throw new AuthoringError('VALIDATION_FAILED', 422);
    }
    return secret;
  }

  @Get('/me/creation-workspace')
  workspace(@Req() request: Request) {
    return this.authoring.workspace(this.secret(request));
  }
  @Get('/me/chapter-balance')
  async balance(@Req() request: Request) {
    return (await this.authoring.workspace(this.secret(request))).balance;
  }
  @Get('/me/ai-consent')
  consent(@Req() request: Request, @Query('id') id: string) {
    return this.authoring.consent(this.secret(request), uuid(id));
  }
  @Put('/me/ai-consent')
  changeConsent(@Req() request: Request, @Body() body: unknown) {
    return this.authoring.changeConsent(this.secret(request, true), body);
  }
  @Put('/me/creation-draft')
  save(@Req() request: Request, @Body() body: unknown) {
    return this.authoring.saveDraft(this.secret(request, true), body);
  }
  @Post('/me/creation-draft/new')
  @HttpCode(200)
  newDraft(@Req() request: Request, @Body() body: unknown) {
    return this.authoring.newDraft(this.secret(request, true), body);
  }
  @Post('/generation-operations')
  async start(
    @Req() request: Request,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const secret = this.secret(request, true);
    const result = await this.authoring.start(
      secret,
      uuid(request.get('idempotency-key')),
      body,
    );
    response.status(result.accepted ? 202 : 200);
    response.setHeader(
      'Location',
      `/api/generation-operations/${result.operation.id}`,
    );
    return result.operation;
  }
  @Get('/generation-operations/:id')
  operation(@Req() request: Request, @Param('id') id: string) {
    return this.authoring.findOperation(this.secret(request), { id: uuid(id) });
  }
  @Get('/me/generation-operations')
  find(@Req() request: Request, @Query('requestKey') key: unknown) {
    return this.authoring.findOperation(this.secret(request), {
      requestKey: uuid(key),
    });
  }
  @Get('/dictionary/suggestions')
  suggestions(@Req() request: Request, @Query() query: unknown) {
    return this.authoring.suggestions(this.secret(request), query);
  }
  @Put('/me/stories/:id/tags')
  tags(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.authoring.saveTags(this.secret(request, true), uuid(id), body);
  }
  @Get('/me/stories/:id')
  story(@Req() request: Request, @Param('id') id: string) {
    return this.authoring.story(this.secret(request), uuid(id));
  }
  @Get('/me/stories/:id/continuation')
  continuation(@Req() request: Request, @Param('id') id: string) {
    return this.authoring.continuation(this.secret(request), uuid(id));
  }
  @Put('/me/stories/:id/continuation')
  saveContinuation(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.authoring.saveContinuation(
      this.secret(request, true),
      uuid(id),
      body,
    );
  }
  @Get('/me/stories')
  stories(@Req() request: Request, @Query('cursor') cursor: unknown) {
    return this.authoring.stories(
      this.secret(request),
      cursor === undefined ? undefined : uuid(cursor),
    );
  }
  @Put('/me/stories/:id/rewrite')
  saveRewrite(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.authoring.saveContinuation(
      this.secret(request, true),
      uuid(id),
      body,
      'rewrite',
    );
  }
  @Put('/me/stories/:id/rewrite/decision')
  decideCandidate(
    @Req() request: Request,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.authoring.decideCandidate(
      this.secret(request, true),
      uuid(id),
      body,
    );
  }
}
