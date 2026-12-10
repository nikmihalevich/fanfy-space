import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  copyFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { assertLocalDocker, docker, projectRoot } from './lib/local-docker.mjs';
import { localBuildArgs } from './lib/local-build-network.mjs';
import { apiInputs, sha256, writeApiContext } from './lib/stage-api-inputs.mjs';
import { validateRelease } from './lib/stage-release-v2.mjs';
import { testCompatibility } from './lib/stage-compatibility.mjs';
import { testCompatibilityRefusal } from './lib/stage-compatibility-regression.mjs';

const project = `fanfy-stage-qa-${randomUUID().slice(0, 8)}`;
const sha = process.env.GITHUB_SHA ?? 'a'.repeat(40);
assert.match(sha, /^[a-f0-9]{40}$/);
const webImage = 'fanfy-stage-web:qa';
const apiImage = process.env.FNF_STAGE_TEST_API_IMAGE ?? 'fanfy-stage-api:qa';
const productionImage = 'fanfy-production-web:qa';
const env = {
  FNF_STAGE_WEB_IMAGE: webImage,
  FNF_STAGE_API_IMAGE: apiImage,
  FNF_STAGE_PORT: '0',
  FNF_STAGE_WEB_ORIGIN: 'https://stage.invalid',
};
const compose = (args, capture = false) =>
  docker(
    [
      'compose',
      '--env-file',
      'ops/local-backend/compose.env',
      '-f',
      'compose.stage.yaml',
      '-p',
      project,
      ...args,
    ],
    { env, capture },
  );
let productionContainer;
let seoContainer;
let releaseContainer;
let releaseDirectory;
let created = false;
let apiDirectory;

function originFor(id) {
  const ports = JSON.parse(
    docker(['inspect', '--format', '{{json .NetworkSettings.Ports}}', id], {
      capture: true,
    }),
  );
  const bindings = ports['3000/tcp'];
  assert.equal(bindings?.length, 1);
  assert.equal(bindings[0].HostIp, '127.0.0.1');
  assert.match(bindings[0].HostPort, /^[1-9]\d{0,4}$/);
  return `http://127.0.0.1:${bindings[0].HostPort}`;
}

async function get(origin, path, status = 200, options = {}) {
  const response = await fetch(`${origin}/${path}`, {
    ...options,
    signal: AbortSignal.timeout(10_000),
  });
  assert.equal(response.status, status, path);
  return response;
}

async function waitForWeb(origin) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const response = await fetch(`${origin}/`, {
        signal: AbortSignal.timeout(2_000),
      });
      await response.body?.cancel();
      if (response.ok) return;
    } catch {
      // Контейнер уже запущен, но Node ещё может не слушать порт.
    }
    await setTimeout(500);
  }
  throw new Error('Production-сервер не запустился.');
}

try {
  assertLocalDocker();
  // Проверяем и формат доставки: scratch-пакет извлекается без его запуска.
  mkdirSync(join(projectRoot, '.runtime'), { recursive: true });
  releaseDirectory = mkdtempSync(
    join(projectRoot, '.runtime', 'stage-release-'),
  );
  copyFileSync(
    join(projectRoot, 'compose.stage.yaml'),
    join(releaseDirectory, 'compose.stage.yaml'),
  );
  const releaseEnv = `FNF_STAGE_COMMIT=${sha}\nFNF_STAGE_WEB_IMAGE=ghcr.io/nikmihalevich/fanfy-space-stage-web@sha256:${'b'.repeat(64)}\nFNF_STAGE_API_IMAGE=ghcr.io/nikmihalevich/fanfy-space-stage-api@sha256:${'c'.repeat(64)}\n`;
  writeFileSync(join(releaseDirectory, 'release.env'), releaseEnv);
  const releaseMetadata = {
    schemaVersion: 2,
    commit: sha,
    web: `ghcr.io/nikmihalevich/fanfy-space-stage-web@sha256:${'b'.repeat(64)}`,
    api: `ghcr.io/nikmihalevich/fanfy-space-stage-api@sha256:${'c'.repeat(64)}`,
    apiInputsSha256: 'd'.repeat(64),
    apiInputs: { version: 1, paths: ['ops/stage/Dockerfile'] },
    composeSha256: sha256(
      readFileSync(join(projectRoot, 'compose.stage.yaml')),
    ),
    provenance: {
      repository: 'nikmihalevich/fanfy-space',
      workflow: '.github/workflows/stage.yml',
      runId: '1',
      runAttempt: '1',
    },
    mode: 'bootstrap',
    previous: null,
    compatibility: null,
  };
  validateRelease(
    releaseMetadata,
    releaseEnv,
    readFileSync(join(projectRoot, 'compose.stage.yaml')),
  );
  const metadataBytes = `${JSON.stringify(releaseMetadata)}\n`;
  writeFileSync(join(releaseDirectory, 'release.json'), metadataBytes);
  writeFileSync(join(releaseDirectory, 'compatibility.json'), 'null\n');
  docker([
    'build',
    '-f',
    'ops/stage/release-v2.Dockerfile',
    '-t',
    'fanfy-stage-release:qa',
    releaseDirectory,
  ]);
  releaseContainer = docker(
    ['create', 'fanfy-stage-release:qa', '/not-executed'],
    { capture: true },
  );
  docker([
    'cp',
    `${releaseContainer}:/release.env`,
    join(releaseDirectory, 'extracted.env'),
  ]);
  assert.equal(
    readFileSync(join(releaseDirectory, 'extracted.env'), 'utf8'),
    releaseEnv,
  );
  docker([
    'cp',
    `${releaseContainer}:/compose.stage.yaml`,
    join(releaseDirectory, 'extracted.yaml'),
  ]);
  assert.equal(
    readFileSync(join(releaseDirectory, 'extracted.yaml'), 'utf8'),
    readFileSync(join(projectRoot, 'compose.stage.yaml'), 'utf8'),
  );
  for (const [file, expected] of [
    ['release.json', metadataBytes],
    ['compatibility.json', 'null\n'],
  ]) {
    docker([
      'cp',
      `${releaseContainer}:/${file}`,
      join(releaseDirectory, `extracted-${file}`),
    ]);
    assert.equal(
      readFileSync(join(releaseDirectory, `extracted-${file}`), 'utf8'),
      expected,
    );
  }
  if (!process.env.FNF_STAGE_TEST_API_IMAGE) {
    apiDirectory = mkdtempSync(join(projectRoot, '.runtime', 'stage-api-'));
    writeApiContext(apiInputs(projectRoot), apiDirectory);
    for (const target of ['tests', 'production']) {
      docker([
        'build',
        ...localBuildArgs(),
        '--platform',
        'linux/amd64',
        '--target',
        target,
        '-f',
        join(apiDirectory, 'ops/stage/Dockerfile'),
        ...(target === 'production' ? ['-t', apiImage] : []),
        apiDirectory,
      ]);
    }
    // PR без GHCR/secrets проверяет драйвер на двух независимых запусках образа.
    // Это не свидетельство межверсионной совместимости — оно выдаётся при publish.
    testCompatibility(
      { api: apiImage, composeSha256: '0'.repeat(64) },
      { api: apiImage, composeSha256: '0'.repeat(64) },
      sha,
    );
    testCompatibilityRefusal(apiImage);
  }
  docker([
    'build',
    '--build-arg',
    'FNF_STAGE_DEMOS=1',
    '--build-arg',
    `FNF_COMMIT_SHA=${sha}`,
    '-t',
    webImage,
    '.',
  ]);
  // Отдельная обычная сборка: runtime-флаг не должен открывать её демо.
  docker([
    'build',
    '--build-arg',
    'FNF_STAGE_DEMOS=0',
    '-t',
    productionImage,
    '.',
  ]);
  productionContainer = docker(
    [
      'run',
      '-d',
      '--name',
      `${project}-production`,
      '-p',
      '127.0.0.1::3000',
      '-e',
      'FNF_STAGE_DEMOS=1',
      productionImage,
    ],
    { capture: true },
  );
  const productionOrigin = originFor(productionContainer);
  await waitForWeb(productionOrigin);
  for (const path of [
    'ui-kit/',
    'stories/preview/',
    'stories/new/?preview=1',
    'my-stories/?preview=1',
  ]) {
    const response = await fetch(`${productionOrigin}/${path}`, {
      signal: AbortSignal.timeout(20_000),
    });
    const html = await response.text();
    assert.ok(
      response.status === 404 || html.includes('NEXT_HTTP_ERROR_FALLBACK;404'),
      path,
    );
  }
  created = true;
  compose(['up', '-d', '--wait', '--wait-timeout', '120']);
  let origin = originFor(compose(['ps', '-q', 'relay'], true));
  assert.deepEqual(await (await get(origin, 'api/health/')).json(), {
    ok: true,
    commit: sha,
  });
  const catalog = await (await get(origin, 'api/stories/summaries/')).json();
  assert.deepEqual(
    catalog.map((story) => story.id),
    [3, 2, 1],
  );
  await get(origin, 'api/stories/4/', 404);
  await get(origin, 'api/account/', 401);
  await get(origin, 'api/account/', 401, {
    headers: { 'X-Fanfy-Session': 'forged' },
  });
  await get(origin, 'api/stories/', 404, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: env.FNF_STAGE_WEB_ORIGIN,
    },
    body: '{}',
  });
  await get(origin, 'api/stories/1/', 404, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'If-Match': '1',
      Origin: env.FNF_STAGE_WEB_ORIGIN,
    },
    body: '{}',
  });
  await get(origin, 'api/dev-login/', 404);
  compose([
    'exec',
    '-T',
    'api',
    'python',
    '-B',
    '-c',
    "from pathlib import Path; import json; assert not Path('ops/local-backend/local_session.py').exists(); p=json.loads(Path('/run/fanfy/access.json').read_text()); assert p['allowed_account_ids']==[]",
  ]);
  const apiId = compose(['ps', '-q', 'api'], true);
  const api = JSON.parse(docker(['inspect', apiId], { capture: true }))[0];
  assert.equal(Object.keys(api.NetworkSettings.Networks).length, 1);
  assert.deepEqual(api.HostConfig.PortBindings, {});
  const network = Object.keys(api.NetworkSettings.Networks)[0];
  assert.equal(
    JSON.parse(docker(['network', 'inspect', network], { capture: true }))[0]
      .Internal,
    true,
  );

  // Отдельный обычный production с явным SEO-допуском, только на QA-данных.
  // Namespace relay даёт тот же loopback API без публикации нового порта.
  seoContainer = docker(
    [
      'run',
      '-d',
      '--name',
      `${project}-seo`,
      '--network',
      `container:${compose(['ps', '-q', 'relay'], true)}`,
      '-e',
      'PORT=3001',
      '-e',
      'FNF_API_ORIGIN=http://127.0.0.1:8765',
      '-e',
      'FNF_SITE_ORIGIN=https://fanfy.example',
      '-e',
      'FNF_SEO_INDEXING=1',
      productionImage,
    ],
    { capture: true },
  );
  docker([
    'exec',
    seoContainer,
    'node',
    '--input-type=module',
    '-e',
    `
      import assert from 'node:assert/strict';
      import { setTimeout } from 'node:timers/promises';
      const base = 'http://127.0.0.1:3001';
      for (let attempt = 0; ; attempt++) {
        try { await fetch(base + '/'); break; }
        catch (error) { if (attempt === 29) throw error; await setTimeout(1000); }
      }
      async function html(path, status = 200) {
        const response = await fetch(base + path);
        assert.equal(response.status, status, path);
        return response.text();
      }
      for (const path of ['/', '/library/', '/stories/1/']) {
        const text = await html(path);
        assert.match(text, /name="robots" content="index, follow"/, path);
        assert.match(text, /rel="canonical" href="https:\\/\\/fanfy.example\\//, path);
        assert.ok(!text.includes('LOCAL_PRIVATE_STORY_BODY'), path);
        if (path === '/stories/1/') {
          assert.match(text, /<article/);
          assert.ok(text.includes('Утром море оставило'));
          assert.ok(text.includes('application/ld+json'));
        } else {
          assert.ok(text.includes('href="/stories/1/"'), path);
        }
      }
      for (const path of ['/library/?search=secret', '/stories/1/?chapter=2', '/stories/3/', '/my-stories/', '/stories/new/', '/stories/1/edit/']) {
        const text = await html(path);
        assert.match(text, /name="robots" content="noindex, nofollow"/, path);
      }
      for (const path of ['/stories/4/', '/stories/999999/', '/stories/invalid/']) {
        const text = await html(path, 404);
        assert.ok(!text.includes('LOCAL_PRIVATE_STORY_BODY'), path);
        assert.ok(!text.includes('Закрытая тестовая история'), path);
      }
      const map = await html('/sitemap.xml');
      assert.deepEqual([...map.matchAll(/<loc>(.*?)<\\/loc>/g)].map(match => match[1]).sort(), [
        'https://fanfy.example/', 'https://fanfy.example/library/',
        'https://fanfy.example/stories/1/', 'https://fanfy.example/stories/2/'
      ].sort());
      assert.ok(!map.includes('<lastmod>'));
      const rules = await html('/robots.txt');
      assert.ok(rules.includes('Sitemap: https://fanfy.example/sitemap.xml'));
      console.log('SEO production: HTML, metadata, canonical, sitemap, HTTP 404 и приватность проверены.');
    `,
  ]);
  docker(['rm', '-f', seoContainer]);
  seoContainer = undefined;

  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(
        new URL('../node_modules/@playwright/test/cli.js', import.meta.url),
      ),
      'test',
      '--config',
      'playwright.stage.config.ts',
    ],
    {
      cwd: projectRoot,
      env: { ...process.env, FNF_STAGE_TEST_ORIGIN: origin },
      stdio: 'inherit',
    },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'Stage-браузерные тесты должны пройти.');
  // Проверяем сохранность изменённого значения, не только повторную загрузку fixtures.
  compose([
    'exec',
    '-T',
    '--user',
    '10001:10001',
    'api',
    'python',
    '-B',
    '-c',
    "import sqlite3; db=sqlite3.connect('/data/db/fanfy.sqlite3'); db.execute(\"UPDATE stories SET title='Persistent stage QA' WHERE id=1\"); db.commit()",
  ]);
  compose(['up', '-d', '--force-recreate', '--wait', '--wait-timeout', '120']);
  origin = originFor(compose(['ps', '-q', 'relay'], true));
  const updated = await (await get(origin, 'api/stories/summaries/')).json();
  assert.equal(
    updated.find((story) => story.id === 1).title,
    'Persistent stage QA',
  );
  compose([
    'exec',
    '-T',
    '--user',
    '10001:10001',
    'api',
    'python',
    '-B',
    '-c',
    "import sqlite3; db=sqlite3.connect('/data/db/fanfy.sqlite3'); assert db.execute('SELECT count(*) FROM generation_jobs').fetchone()[0]==0",
  ]);
  console.log(
    'Production stage: браузеры, изоляция, запрет входа и сохранность данных проверены.',
  );
} catch (error) {
  if (created) compose(['logs', '--no-color', '--tail', '80']);
  throw error;
} finally {
  if (seoContainer) docker(['rm', '-f', seoContainer]);
  if (created) compose(['down', '--volumes']);
  if (productionContainer) docker(['rm', '-f', productionContainer]);
  if (releaseContainer) docker(['rm', releaseContainer]);
  if (releaseDirectory) rmSync(releaseDirectory, { recursive: true });
  if (apiDirectory) rmSync(apiDirectory, { recursive: true });
}
