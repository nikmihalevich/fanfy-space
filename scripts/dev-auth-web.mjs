import { spawn } from 'node:child_process';
import { readSessionConfiguration } from '@fanfy/backend/accounts';

try {
  const configuration = readSessionConfiguration();
  if (!process.env.npm_execpath) throw new Error();
  const child = spawn(
    process.execPath,
    [
      process.env.npm_execpath,
      'run',
      'dev',
      '--workspace',
      '@fanfy/web',
      '--',
      '--port',
      new URL(configuration.webOrigin).port || '80',
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        FNF_DEV_API_ORIGIN: configuration.apiOrigin,
        FNF_AUTHORING_API_ORIGIN: configuration.apiOrigin,
        FNF_PUBLIC_API_ORIGIN: configuration.apiOrigin,
      },
    },
  );
  child.on('error', () => {
    process.exitCode = 1;
  });
  child.on('exit', (code) => {
    process.exitCode = code ?? 1;
  });
} catch {
  console.error(
    'Для локального frontend нужна корректная изолированная серверная конфигурация. Запускайте через npm run dev:auth.',
  );
  process.exitCode = 1;
}
