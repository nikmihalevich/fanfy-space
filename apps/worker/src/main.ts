import 'reflect-metadata';
import { readLocalConfiguration } from '@fanfy/backend/infrastructure';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

try {
  readLocalConfiguration();
  const app = await NestFactory.createApplicationContext(AppModule, {
    abortOnError: false,
    logger: false,
  });
  app.enableShutdownHooks();
} catch {
  console.error('Worker не запущен. Проверьте локальный режим, БД и миграции.');
  process.exitCode = 1;
}
