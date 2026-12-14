import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { Catch, HttpException } from '@nestjs/common';
import { AccessError } from '@fanfy/backend/accounts';
import { AuthoringError } from '@fanfy/backend/authoring';
import type { Response } from 'express';

@Catch()
export class ApiErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    response.setHeader('Cache-Control', 'no-store');
    if (error instanceof AccessError || error instanceof AuthoringError) {
      response.status(error.status).json({ error: { code: error.code } });
      return;
    }
    if (error instanceof HttpException) {
      const status = error.getStatus();
      const body = error.getResponse();
      if (
        status === 503 &&
        typeof body === 'object' &&
        'status' in body &&
        body.status === 'unavailable'
      ) {
        response.status(503).json({ status: 'unavailable' });
        return;
      }
      response.status(status).json({
        error: {
          code: status === 404 ? 'RESOURCE_NOT_FOUND' : 'INVALID_REQUEST',
        },
      });
      return;
    }
    response.status(503).json({ error: { code: 'SERVICE_UNAVAILABLE' } });
  }
}
