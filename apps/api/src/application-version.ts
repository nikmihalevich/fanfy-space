import { readFileSync } from 'node:fs';

export function readApplicationVersion() {
  const manifest: unknown = JSON.parse(
    readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
  );
  if (
    typeof manifest !== 'object' ||
    manifest === null ||
    !('version' in manifest) ||
    typeof manifest.version !== 'string'
  ) {
    throw new Error('Не найдена версия приложения.');
  }
  return manifest.version;
}
