import { readSessionConfiguration } from '../accounts/session-configuration.js';

export function readDevLoginConfiguration(
  environment: NodeJS.ProcessEnv = process.env,
) {
  const configuration = readSessionConfiguration(environment);
  if (
    environment.FNF_SERVER_MODE !== 'stage' &&
    environment.FNF_DEV_LOGIN !== '1'
  )
    return null;
  return configuration;
}
