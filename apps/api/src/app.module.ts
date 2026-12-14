import { InfrastructureModule } from '@fanfy/backend/infrastructure';
import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { AccountsModule } from '@fanfy/backend/accounts';
import { SessionController } from './access/session.controller.js';
import { AuthoringModule } from '@fanfy/backend/authoring';
import { AuthoringController } from './authoring/authoring.controller.js';

@Module({
  imports: [InfrastructureModule, AccountsModule, AuthoringModule],
  controllers: [HealthController, SessionController, AuthoringController],
})
export class AppModule {}
