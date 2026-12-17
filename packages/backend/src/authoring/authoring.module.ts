import { Module } from '@nestjs/common';
import { InfrastructureModule } from '../infrastructure/infrastructure.module.js';
import { AuthoringService } from './authoring-service.js';

@Module({
  imports: [InfrastructureModule],
  providers: [AuthoringService],
  exports: [AuthoringService],
})
export class AuthoringModule {}
