import { writeFile } from 'node:fs/promises';
import {
  InfrastructureService,
  infrastructureQueue,
} from '@fanfy/backend/infrastructure';
import { Inject, Injectable } from '@nestjs/common';
import type { OnModuleInit } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import {
  FirstChapterProcessor,
  generationQueue,
} from '@fanfy/backend/authoring';
import {
  devFirstChapterEnabled,
  preparedFirstChapter,
} from '@fanfy/backend/dev-authoring';

@Injectable()
export class WorkerService implements OnModuleInit, OnModuleDestroy {
  private recoveryTimer?: ReturnType<typeof setInterval>;
  private recovering?: Promise<void>;
  constructor(
    @Inject(InfrastructureService)
    private readonly infrastructure: InfrastructureService,
  ) {}

  async onModuleInit() {
    try {
      await this.infrastructure.queue.work(
        infrastructureQueue,
        { pollingIntervalSeconds: 1 },
        async () => {
          await this.infrastructure.database.$queryRaw`SELECT 1`;
          return { status: 'ok' };
        },
      );
      if (devFirstChapterEnabled()) {
        const processor = new FirstChapterProcessor(
          this.infrastructure,
          preparedFirstChapter,
        );
        await this.infrastructure.queue.work<{ operationId: string }>(
          generationQueue,
          { pollingIntervalSeconds: 1 },
          async (jobs) => {
            for (const job of jobs)
              await processor.process(job.data.operationId);
          },
        );
        const recover = () => {
          if (this.recovering) return;
          this.recovering = processor
            .recover()
            .then(async () => {
              if (
                this.infrastructure.configuration.stage &&
                (await this.infrastructure.isReady())
              )
                await writeFile('/tmp/worker-ready', '');
            })
            .catch(() => {
              console.error('Не удалось сверить операции первой главы.');
            })
            .finally(() => {
              this.recovering = undefined;
            });
        };
        recover();
        this.recoveryTimer = setInterval(recover, 5000);
      }
    } catch {
      // При отказе init Nest ещё не вернул context, который мог бы закрыть bootstrap.
      await this.infrastructure.onModuleDestroy();
      throw new Error('Не удалось запустить обработчик технической очереди.');
    }
    console.log(
      `Worker готов: техническая очередь${devFirstChapterEnabled() ? ' и бесплатный ответ первой главы' : ', без генерации'}.`,
    );
  }
  async onModuleDestroy() {
    clearInterval(this.recoveryTimer);
    await this.recovering;
  }
}
