import { stageOrigins } from '@fanfy/api-contracts/stage';
import { readServerConfiguration } from '../infrastructure/server-configuration.js';

export function readSessionConfiguration(
  environment: NodeJS.ProcessEnv = process.env,
) {
  const { apiPort, stage } = readServerConfiguration(environment);
  if (stage) {
    const origins = stageOrigins(
      environment.FNF_AUTH_WEB_ORIGIN,
      environment.FNF_INTERNAL_API_ORIGIN,
    );
    if (!origins)
      throw new Error('Проверьте HTTPS origin и внутренний адрес API.');
    return origins;
  }
  const webOrigin = environment.FNF_AUTH_WEB_ORIGIN ?? 'http://127.0.0.1:3000';
  const url = new URL(webOrigin);
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/' ||
    webOrigin !== url.origin
  )
    throw new Error('Вход требует точный локальный HTTP origin на 127.0.0.1.');
  return { webOrigin, apiOrigin: `http://127.0.0.1:${apiPort}` };
}
