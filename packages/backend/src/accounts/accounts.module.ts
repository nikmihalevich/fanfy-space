import { Module } from '@nestjs/common';
import { InfrastructureModule } from '../infrastructure/infrastructure.module.js';
import { SessionService } from './session-service.js';

@Module({
  imports: [InfrastructureModule],
  providers: [SessionService],
  exports: [SessionService],
})
export class AccountsModule {}
