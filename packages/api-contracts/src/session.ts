import { z } from 'zod';

export const accountSchema = z.strictObject({
  id: z.uuid(),
  email: z.string().max(320).optional(),
  canAccessAdmin: z.literal(true).optional(),
});
export const googleStartSchema = z.strictObject({
  returnTo: z.string().max(2048),
});
export const googleRedirectSchema = z.strictObject({
  url: z
    .url()
    .refine((value) => new URL(value).origin === 'https://accounts.google.com'),
});
export const authenticatedSessionSchema = z.strictObject({
  account: accountSchema,
  csrfToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  expiresAt: z.iso.datetime(),
});
export const sessionResponseSchema = z.union([
  authenticatedSessionSchema,
  z.strictObject({
    account: z.null(),
    csrfToken: z.null(),
    expiresAt: z.null(),
  }),
]);
export const devLoginRequestSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export const accessErrorSchema = z.strictObject({
  error: z.strictObject({
    code: z.enum([
      'AUTHENTICATION_REQUIRED',
      'ACCOUNT_BLOCKED',
      'CSRF_REJECTED',
      'INVALID_REQUEST',
      'DEV_LINK_INVALID',
      'SERVICE_UNAVAILABLE',
      'RESOURCE_NOT_FOUND',
    ]),
  }),
});
export type AuthenticatedSession = z.infer<typeof authenticatedSessionSchema>;

const json = (schema: z.ZodType, description: string) => ({
  description,
  content: {
    'application/json': {
      schema: z.toJSONSchema(schema, { target: 'openapi-3.0' }),
    },
  },
});

export function createSessionOpenApiPaths(
  devLoginEnabled: boolean,
  googleEnabled = false,
) {
  const errors = {
    '400': json(accessErrorSchema, 'Некорректный запрос'),
    '401': json(accessErrorSchema, 'Требуется вход'),
    '403': json(accessErrorSchema, 'Доступ запрещён'),
    '503': json(accessErrorSchema, 'Временная недоступность'),
  };
  const paths: Record<string, unknown> = {
    '/api/session': {
      get: {
        operationId: 'getSession',
        responses: {
          '200': json(sessionResponseSchema, 'Сессия или отсутствие входа'),
          '503': errors['503'],
        },
      },
    },
    '/api/me': {
      get: {
        operationId: 'getCurrentAccount',
        security: [{ sessionCookie: [] }],
        responses: { '200': json(accountSchema, 'Текущий аккаунт'), ...errors },
      },
    },
    '/api/logout': {
      post: {
        operationId: 'logout',
        security: [{ sessionCookie: [] }],
        parameters: [
          {
            name: 'Origin',
            in: 'header',
            required: true,
            schema: { type: 'string' },
          },
          {
            name: 'X-CSRF-Token',
            in: 'header',
            required: true,
            schema: { type: 'string' },
          },
        ],
        responses: {
          '204': { description: 'Текущая сессия отозвана' },
          ...errors,
        },
      },
    },
  };
  if (googleEnabled) {
    paths['/api/auth/google/start'] = {
      post: {
        operationId: 'startGoogleLogin',
        parameters: [
          {
            name: 'Origin',
            in: 'header',
            required: true,
            schema: { type: 'string' },
          },
        ],
        requestBody: {
          required: true,
          ...json(googleStartSchema, 'Страница возврата'),
        },
        responses: {
          '200': json(
            googleRedirectSchema,
            'Адрес входа Google и временная cookie',
          ),
          '429': json(accessErrorSchema, 'Слишком много попыток'),
          ...errors,
        },
      },
    };
    paths['/api/auth/google/callback'] = {
      get: {
        operationId: 'finishGoogleLogin',
        parameters: [
          {
            name: '__Host-fnf_google',
            in: 'cookie',
            required: true,
            schema: { type: 'string' },
          },
          ...['state', 'code', 'error'].map((name) => ({
            name,
            in: 'query',
            required: name === 'state',
            schema: { type: 'string' },
          })),
        ],
        responses: {
          '303': { description: 'Сессия Fanfy и возврат на исходную страницу' },
          ...errors,
        },
      },
    };
  }
  if (devLoginEnabled)
    paths['/api/dev/login'] = {
      get: {
        operationId: 'getDevLoginPage',
        responses: {
          '303': {
            description:
              'Переход на локальную страницу подтверждения, без выдачи сессии',
          },
        },
      },
      post: {
        operationId: 'exchangeDevLogin',
        parameters: [
          {
            name: 'Origin',
            in: 'header',
            required: true,
            schema: { type: 'string' },
          },
        ],
        requestBody: {
          required: true,
          ...json(devLoginRequestSchema, 'Одноразовый секрет'),
        },
        responses: {
          '200': json(authenticatedSessionSchema, 'Обычная сессия'),
          ...errors,
        },
      },
    };
  return paths;
}
