import { Module } from '@nestjs/common';
import { InfrastructureModule } from '../infrastructure/infrastructure.module.js';
import { ReadingService } from './reading-service.js';

@Module({
  imports: [InfrastructureModule],
  providers: [ReadingService],
  exports: [ReadingService],
})
export class ReadingModule {}
