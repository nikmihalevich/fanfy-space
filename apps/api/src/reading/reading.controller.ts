import {
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Req,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Request } from 'express';
import {
  publicStoryIdSchema,
  readingLocaleSchema,
  readCatalogQuery,
} from '@fanfy/api-contracts/reading';
import { ReadingService } from '@fanfy/backend/reading';

@Controller('/api/stories')
export class ReadingController {
  constructor(
    @Inject(ReadingService) private readonly reading: ReadingService,
  ) {}

  @Get()
  catalog(@Req() request: Request) {
    const parsed = readCatalogQuery(
      new URL(request.originalUrl, 'http://localhost').searchParams,
    );
    if (!parsed.success) throw new UnprocessableEntityException();
    return this.reading.catalog(parsed.data);
  }

  @Get(':id')
  story(@Param('id') id: string, @Req() request: Request) {
    const parsed = publicStoryIdSchema.safeParse(id);
    if (!parsed.success) throw new NotFoundException();
    const params = new URL(request.originalUrl, 'http://localhost')
      .searchParams;
    const locale = readingLocaleSchema.safeParse(params.get('locale') ?? 'ru');
    if (!locale.success || params.size > Number(params.has('locale')))
      throw new UnprocessableEntityException();
    return this.reading.story(parsed.data, locale.data);
  }
}
