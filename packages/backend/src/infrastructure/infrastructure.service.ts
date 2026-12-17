import { Injectable } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createDatabase } from './database.js';
import { readServerConfiguration } from './server-configuration.js';
import { createQueue, infrastructureQueue } from './queue.js';
import { generationQueue } from '../authoring/generation-queue.js';

@Injectable()
export class InfrastructureService implements OnModuleInit, OnModuleDestroy {
  readonly configuration = readServerConfiguration();
  readonly database = createDatabase(this.configuration.databaseUrl);
  readonly queue = createQueue(this.configuration.databaseUrl);

  async onModuleInit() {
    try {
      await this.database.$connect();
      // Не принимать задания на старой схеме или до загрузки начальных названий.
      const kinds = await this.database.dictionaryName.groupBy({
        by: ['kind'],
        where: { role: 'main' },
      });
      if (kinds.length !== 2) throw new Error('Справочники не загружены.');
      await this.queue.start();
      if (!(await this.queuesReady())) {
        throw new Error('Отсутствует техническая очередь.');
      }
    } catch {
      await this.onModuleDestroy();
      throw new Error(
        'Проверьте БД, миграции, загрузку справочников и схему очереди.',
      );
    }
  }

  private async queuesReady() {
    return (
      Boolean(await this.queue.getQueue(infrastructureQueue)) &&
      (!this.configuration.stage ||
        Boolean(await this.queue.getQueue(generationQueue)))
    );
  }

  async isReady() {
    try {
      await this.database.$queryRaw`SELECT 1`;
      return await this.queuesReady();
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
