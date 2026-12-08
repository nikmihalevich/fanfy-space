import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../vendor/fanfy/', import.meta.url));

export async function verifyBackend() {
  const manifest = JSON.parse(
    await readFile(path.join(root, 'manifest.json'), 'utf8'),
  );
  const actual = [];

  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new Error('В снимке backend обнаружена символическая ссылка.');
      }
      if (entry.isDirectory()) {
        await visit(full);
      } else if (entry.isFile() && full !== path.join(root, 'manifest.json')) {
        const relative = path.relative(root, full).split(path.sep).join('/');
        const hash = createHash('sha256')
          .update(await readFile(full))
          .digest('hex');
        if (hash !== manifest.files[relative]) {
          throw new Error(`Изменился исходный файл backend: ${relative}`);
        }
        actual.push(relative);
      }
    }
  }

  await visit(root);
  if (
    JSON.stringify(actual.sort()) !==
    JSON.stringify(Object.keys(manifest.files).sort())
  ) {
    throw new Error('Изменился список файлов снимка backend.');
  }
  return actual.length;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    console.log(
      `Backend: проверены ${await verifyBackend()} неизменённых файлов.`,
    );
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : 'Ошибка проверки backend.',
    );
    process.exitCode = 1;
  }
}
