import { Module } from '@nestjs/common';
import { InfrastructureModule } from '../infrastructure/infrastructure.module.js';
import { SessionService } from './session-service.js';
import { GoogleLogin } from './google-login.js';

@Module({
  imports: [InfrastructureModule],
  providers: [SessionService, GoogleLogin],
  exports: [SessionService, GoogleLogin],
})
export class AccountsModule {}
