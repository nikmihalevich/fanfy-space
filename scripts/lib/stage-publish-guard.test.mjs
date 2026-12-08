import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { canPromoteStage } from './stage-publish-guard.mjs';

function repository(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'fanfy-stage-guard-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    }).trim();
  git('init', '-b', 'dev');
  git('config', 'user.name', 'Stage test');
  git('config', 'user.email', 'stage@example.invalid');
  const commit = (path, content) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), content);
    git('add', '.');
    git('commit', '-m', path);
    return git('rev-parse', 'HEAD');
  };
  return { cwd, git, commit };
}

for (const [source, destination, expected] of [
  ['app.js', 'docs/app.js', false],
  ['app.js', 'app.md', false],
  ['docs/app.js', 'app.js', false],
  ['app.md', 'app.js', false],
  ['docs/old.js', 'docs/new.js', true],
  ['README.md', 'nested/README.md', true],
]) {
  test(`переименование ${source} → ${destination}: docs-only=${expected}`, (t) => {
    const { cwd, git, commit } = repository(t);
    git('config', 'diff.renames', 'true');
    const a = commit(source, 'same content\n');
    mkdirSync(dirname(join(cwd, destination)), { recursive: true });
    git('mv', source, destination);
    git('commit', '-m', 'rename');
    const b = git('rev-parse', 'HEAD');
    assert.equal(
      git('diff', '--name-status', a, b),
      `R100\t${source}\t${destination}`,
    );
    assert.equal(canPromoteStage(a, b, cwd), expected);

    // Проверяем те же glob-шаблоны workflow для ОБОИХ путей rename.
    const workflow = readFileSync('.github/workflows/stage.yml', 'utf8');
    const patterns = workflow
      .match(/paths-ignore:\n((?:\s+- '[^']+'\n)+)/)[1]
      .matchAll(/'([^']+)'/g);
    const ignored = [...patterns].map((match) => match[1]);
    assert.deepEqual(ignored, ['docs/**', '**/*.md']);
    assert.equal(
      [source, destination].every((path) =>
        ignored.some((pattern) => posix.matchesGlob(path, pattern)),
      ),
      expected,
    );
  });
}

test('запоздавший A после публикации B не двигает указатель назад', (t) => {
  const { cwd, commit } = repository(t);
  const a = commit('app.js', 'A');
  const b = commit('app.js', 'B');
  let pointer = a;
  for (const candidate of [b, a, b, a]) {
    if (canPromoteStage(candidate, b, cwd)) pointer = candidate;
    assert.equal(pointer, b);
  }
});

test('новый код во время сборки блокирует A, docs-only после него не блокирует B', (t) => {
  const { cwd, commit } = repository(t);
  const a = commit('app.js', 'A');
  const b = commit('app.js', 'B');
  commit('docs/stage.txt', 'docs');
  const head = commit('nested/README.md', 'docs');
  assert.equal(canPromoteStage(a, head, cwd), false);
  assert.equal(canPromoteStage(b, head, cwd), true);
  assert.equal(canPromoteStage(head, head, cwd), true);
});

test('код, пришедший после проверки A, публикуется только после освобождения блокировки', (t) => {
  const { cwd, commit } = repository(t);
  const a = commit('app.js', 'A');
  assert.equal(canPromoteStage(a, a, cwd), true);
  const b = commit('app.js', 'B');
  // Пока A держит workflow lock, B не может опубликовать указатель.
  let pointer = a;
  if (canPromoteStage(b, b, cwd)) pointer = b;
  assert.equal(canPromoteStage(a, b, cwd), false);
  assert.equal(pointer, b);
});

test('revert не маскирует более новые релизы совпадением деревьев', (t) => {
  const { cwd, commit } = repository(t);
  const a = commit('app.js', 'A');
  const b = commit('app.js', 'B');
  const c = commit('app.js', 'A');
  assert.equal(canPromoteStage(a, c, cwd), false);
  assert.equal(canPromoteStage(b, c, cwd), false);
  assert.equal(canPromoteStage(c, c, cwd), true);
});

test('опубликованный docs-only HEAD нельзя заменить старой сборкой с тем же кодом', (t) => {
  const { cwd, commit } = repository(t);
  const a = commit('app.js', 'A');
  const docs = commit('README.md', 'docs');
  const head = commit('docs/stage.txt', 'docs');
  assert.equal(canPromoteStage(a, head, cwd, docs), false);
  assert.equal(canPromoteStage(docs, head, cwd, a), true);
  assert.equal(canPromoteStage(docs, head, cwd, docs), true);
  assert.equal(canPromoteStage(docs, head, cwd, 'f'.repeat(40)), false);
});

test('merge сравнивается с первым родителем, чужая история запрещена', (t) => {
  const { cwd, git, commit } = repository(t);
  const a = commit('app.js', 'A');
  git('checkout', '-b', 'feature');
  const feature = commit('app.js', 'B');
  git('checkout', 'dev');
  git('merge', '--no-ff', 'feature', '-m', 'merge code');
  const b = git('rev-parse', 'HEAD');
  assert.equal(canPromoteStage(a, b, cwd), false);
  assert.equal(canPromoteStage(feature, b, cwd), false);
  git('checkout', '-b', 'docs');
  commit('docs/stage.txt', 'docs');
  git('checkout', 'dev');
  git('merge', '--no-ff', 'docs', '-m', 'merge docs');
  const head = git('rev-parse', 'HEAD');
  assert.equal(canPromoteStage(b, head, cwd), true);
  assert.throws(() => canPromoteStage('bad', head, cwd));
});

test('workflow держит общую блокировку и проверяет свежесть после immutable push перед dev push', () => {
  const workflow = readFileSync('.github/workflows/stage.yml', 'utf8');
  assert.match(workflow, /group: stage-publish-dev/);
  assert.match(workflow, /cancel-in-progress: false/);
  assert.match(workflow, /fetch-depth: 0/);
  assert.match(
    workflow,
    /paths-ignore:\n\s+- 'docs\/\*\*'\n\s+- '\*\*\/\*\.md'/,
  );
  assert.match(workflow, /run: node scripts\/publish-stage-v2\.mjs/);
  const publisher = readFileSync('scripts/publish-stage-v2.mjs', 'utf8');
  const immutable = publisher.indexOf(
    "docker(['push', tag]);",
    publisher.indexOf('ops/stage/release-v2.Dockerfile'),
  );
  const current = publisher.indexOf(
    'const current = readStageBaseline',
    immutable,
  );
  const guard = publisher.indexOf('freshness(current)', current);
  const pointer = publisher.indexOf(
    "docker(['push', `${repository}-release:dev-v2`])",
    guard,
  );
  assert.ok(immutable > 0 && immutable < guard && guard < pointer);
  assert.ok(immutable < current && current < guard);
  assert.match(publisher, /canPromoteStage\(\s*sha,[\s\S]*previous\?\.commit/);
  assert.match(
    publisher.slice(current, guard),
    /assertSameBaseline\(previous, current\)/,
  );
  assert.equal(
    publisher.match(/docker\(\['push', `\$\{repository\}-release:dev-v2`\]/g)
      .length,
    1,
  );
  assert.doesNotMatch(
    publisher,
    /docker\(\['push', `\$\{repository\}-release:dev`\]/,
  );
});

test('CLI перечитывает origin/dev после сборки и закрывается при ошибке fetch', (t) => {
  const { cwd, git, commit } = repository(t);
  const a = commit('app.js', 'A');
  const docs = commit('README.md', 'docs');
  git('remote', 'add', 'origin', cwd);
  git('checkout', '--detach', a);
  const output = join(cwd, 'guard-output');
  const cli = fileURLToPath(
    new URL('../stage-publish-guard.mjs', import.meta.url),
  );
  const run = (current = '') => {
    writeFileSync(output, '');
    execFileSync(process.execPath, [cli], {
      cwd,
      env: {
        ...process.env,
        GITHUB_SHA: a,
        GITHUB_OUTPUT: output,
        FNF_STAGE_CURRENT_COMMIT: current,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return readFileSync(output, 'utf8');
  };
  assert.equal(run(), 'promote=true\n');
  assert.equal(run(docs), 'promote=false\n');
  assert.equal(git('rev-parse', 'origin/dev'), docs);
  git('checkout', 'dev');
  // Не включаем файл Actions output в тестовые коммиты.
  rmSync(output);
  const b = commit('app.js', 'B');
  git('checkout', '--detach', a);
  assert.equal(run(), 'promote=false\n');
  assert.equal(git('rev-parse', 'origin/dev'), b);
  git('remote', 'remove', 'origin');
  assert.throws(run);
  assert.equal(readFileSync(output, 'utf8'), '');
});
