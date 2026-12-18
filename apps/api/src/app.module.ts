import { InfrastructureModule } from '@fanfy/backend/infrastructure';
import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { AccountsModule } from '@fanfy/backend/accounts';
import { SessionController } from './access/session.controller.js';
import { GoogleController } from './access/google.controller.js';
import { AuthoringModule } from '@fanfy/backend/authoring';
import { AuthoringController } from './authoring/authoring.controller.js';
import { ReadingModule } from '@fanfy/backend/reading';
import { ReadingController } from './reading/reading.controller.js';
import { AdminController } from './admin/admin.controller.js';
import { AdminService } from '@fanfy/backend/admin';

@Module({
  providers: [AdminService],
  imports: [
    InfrastructureModule,
    AccountsModule,
    AuthoringModule,
    ReadingModule,
  ],
  controllers: [
    AdminController,
    HealthController,
    SessionController,
    GoogleController,
    AuthoringController,
    ReadingController,
  ],
})
export class AppModule {}
