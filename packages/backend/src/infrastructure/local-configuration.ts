import { z } from 'zod';

const portSchema = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.int().min(1).max(65535));

export function readLocalConfiguration(
  environment: NodeJS.ProcessEnv = process.env,
) {
  if (
    environment.FNF_SERVER_MODE !== 'local' ||
    environment.NODE_ENV === 'production'
  ) {
    throw new Error(
      'Серверная основа доступна только в явном локальном режиме.',
    );
  }

  const parsed = z
    .object({
      databaseUrl: z.url(),
      apiPort: portSchema,
    })
    .safeParse({
      databaseUrl: environment.FNF_DATABASE_URL,
      apiPort: environment.FNF_API_PORT ?? '3400',
    });

  if (!parsed.success) {
    throw new Error('Проверьте FNF_DATABASE_URL и FNF_API_PORT.');
  }

  const url = new URL(parsed.data.databaseUrl);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== '127.0.0.1' ||
    !url.port ||
    !['/fanfy_next_dev', '/fanfy_next_qa'].includes(url.pathname) ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      'Разрешена только изолированная локальная PostgreSQL Fanfy.',
    );
  }

  return parsed.data;
}

export type LocalConfiguration = ReturnType<typeof readLocalConfiguration>;
