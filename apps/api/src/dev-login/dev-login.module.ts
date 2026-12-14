import { AccountsModule } from '@fanfy/backend/accounts';
import { InfrastructureModule } from '@fanfy/backend/infrastructure';
import { Module } from '@nestjs/common';
import { DevLoginController } from './dev-login.controller.js';

@Module({
  imports: [AccountsModule, InfrastructureModule],
  controllers: [DevLoginController],
})
export class DevLoginModule {}
