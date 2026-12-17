import { z } from 'zod';

export const healthPath = '/health';
export const readinessPath = '/ready';

export const healthResponseSchema = z.strictObject({
  status: z.literal('ok'),
});

export const readinessResponseSchema = z.strictObject({
  status: z.enum(['ready', 'unavailable']),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type ReadinessResponse = z.infer<typeof readinessResponseSchema>;

export function createHealthOpenApiDocument(version: string) {
  const jsonResponse = (schema: z.ZodType, description: string) => ({
    description,
    content: {
      'application/json': {
        schema: z.toJSONSchema(schema, { target: 'openapi-3.0' }),
      },
    },
  });

  return {
    openapi: '3.0.3',
    info: { title: 'Fanfy: серверная основа', version },
    paths: {
      [healthPath]: {
        get: {
          operationId: 'getHealth',
          responses: {
            '200': jsonResponse(healthResponseSchema, 'Процесс работает'),
          },
        },
      },
      [readinessPath]: {
        get: {
          operationId: 'getReadiness',
          responses: {
            '200': jsonResponse(
              readinessResponseSchema,
              'БД и очередь доступны',
            ),
            '503': jsonResponse(
              readinessResponseSchema,
              'БД или очередь недоступны',
            ),
          },
        },
      },
    },
  };
}
