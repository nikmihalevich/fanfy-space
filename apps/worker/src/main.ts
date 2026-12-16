import 'reflect-metadata';
import { readServerConfiguration } from '@fanfy/backend/infrastructure';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

try {
  readServerConfiguration();
  const app = await NestFactory.createApplicationContext(AppModule, {
    abortOnError: false,
    logger: false,
  });
  app.enableShutdownHooks();
} catch {
  console.error('Worker не запущен. Проверьте режим, БД и миграции.');
  process.exitCode = 1;
}
