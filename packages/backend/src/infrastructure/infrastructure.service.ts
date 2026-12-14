import { Injectable } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createDatabase } from './database.js';
import { readLocalConfiguration } from './local-configuration.js';
import { createQueue, infrastructureQueue } from './queue.js';

@Injectable()
export class InfrastructureService implements OnModuleInit, OnModuleDestroy {
  readonly configuration = readLocalConfiguration();
  readonly database = createDatabase(this.configuration.databaseUrl);
  readonly queue = createQueue(this.configuration.databaseUrl);

  async onModuleInit() {
    try {
      await this.database.$connect();
      await this.queue.start();
      if (!(await this.queue.getQueue(infrastructureQueue))) {
        throw new Error('Отсутствует техническая очередь.');
      }
    } catch {
      await this.onModuleDestroy();
      throw new Error(
        'Локальная БД или схема очереди не готовы. Выполните миграцию.',
      );
    }
  }

  async isReady() {
    try {
      await this.database.$queryRaw`SELECT 1`;
      return (await this.queue.getQueue(infrastructureQueue)) !== null;
    } catch {
      return false;
    }
  }

  async onModuleDestroy() {
    try {
      await this.queue.stop({ graceful: true, timeout: 5000 });
    } finally {
      await this.database.$disconnect();
    }
  }
}
