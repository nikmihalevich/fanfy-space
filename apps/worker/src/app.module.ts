import { InfrastructureModule } from '@fanfy/backend/infrastructure';
import { Module } from '@nestjs/common';
import { WorkerService } from './worker.service.js';

@Module({
  imports: [InfrastructureModule],
  providers: [WorkerService],
})
export class AppModule {}
