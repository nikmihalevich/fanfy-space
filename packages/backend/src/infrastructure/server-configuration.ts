import { serviceHost } from '@fanfy/api-contracts/stage';
import { readLocalConfiguration } from './local-configuration.js';

export function readServerConfiguration(env: NodeJS.ProcessEnv = process.env) {
  if (env.FNF_SERVER_MODE !== 'stage')
    return { ...readLocalConfiguration(env), stage: false };
  const databaseUrl = env.FNF_DATABASE_URL;
  const invalid = new Error(
    'Проверьте режим stage и подключение к fanfy_stage.',
  );
  if (
    env.NODE_ENV !== 'production' ||
    !databaseUrl ||
    env.FNF_SERVER_QA ||
    env.FNF_DEV_LOGIN ||
    env.FNF_DEV_FIRST_CHAPTER ||
    (env.FNF_API_PORT !== undefined && env.FNF_API_PORT !== '3400')
  )
    throw invalid;
  // Запрещены параметры драйвера, способные заменить адрес или имя базы.
  try {
    const url = new URL(databaseUrl);
    if (
      !/^postgres(ql)?:\/\/[^/?#\\\s]+:5432\/fanfy_stage$/.test(databaseUrl) ||
      !serviceHost(url.hostname) ||
      !url.username ||
      !url.password ||
      url.pathname !== '/fanfy_stage' ||
      url.port !== '5432'
    )
      throw invalid;
    decodeURIComponent(url.password);
    decodeURIComponent(url.username);
  } catch {
    throw invalid;
  }
  return { stage: true, databaseUrl, apiPort: 3400 };
}
