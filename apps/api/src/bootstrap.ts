import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { simulationEnabled } from '@fanfy/backend/sales';
import { TestPaymentController } from './sales/sales.controller.js';
import { readSessionConfiguration } from '@fanfy/backend/accounts';
import { readDevLoginConfiguration } from '@fanfy/backend/dev-login';
import { DevLoginModule } from './dev-login/dev-login.module.js';
import { ApiErrorFilter } from './access/api-error.filter.js';
import type { Request, Response, NextFunction } from 'express';

export async function createApi() {
  readSessionConfiguration();
  const app = await NestFactory.create<NestExpressApplication>(
    {
      module: AppModule,
      controllers: simulationEnabled() ? [TestPaymentController] : [],
      imports: readDevLoginConfiguration() ? [DevLoginModule] : [],
    },
    {
      abortOnError: false,
      logger: false,
    },
  );
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.useBodyParser('json', { limit: 262144 });
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });
  app.useGlobalFilters(new ApiErrorFilter());

  return app;
}
