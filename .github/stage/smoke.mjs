import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { createGunzip } from 'node:zlib';
import { budget, docker } from './build.mjs';
import { verifyLoaded, images, verifyLabels, digest } from './bundle.mjs';

const pg =
  'postgres@sha256:d37cf83f425854e3332fe14def56d7f1562ee512fe7b7888b9754e3b62d32a85';
const blob = (d) => `blobs/sha256/${d.slice(7)}`;

export async function diffId(stream, remaining, limit = 1024 ** 3) {
  const hash = createHash('sha256');
  let size = 0;
  await pipeline(
    stream,
    createGunzip(),
    async (chunks) => {
      for await (const chunk of chunks) {
        size += chunk.length;
        remaining.bytes -= chunk.length;
        assert(size <= limit && remaining.bytes >= 0);
        hash.update(chunk);
      }
    },
    { signal: AbortSignal.timeout(120000) },
  );
  return 'sha256:' + hash.digest('hex');
}

async function load(dir, image, cleanup, remaining, context) {
  const Config = blob(image.config_digest);
  const Layers = image.layers.map(blob);
  for (const [i, path] of Layers.entries()) {
    assert.equal(
      await diffId(createReadStream(join(dir, path)), remaining),
      image.diff_ids[i],
    );
  }
  // Адаптер docker load для классического Docker. OCI manifest не изменяется.
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify([{ Config, Layers, RepoTags: [] }]),
  );
  execFileSync(
    'tar',
    ['-cf', 'load.tar', 'manifest.json', Config, ...new Set(Layers)],
    { cwd: dir, stdio: 'ignore', timeout: 120000 },
  );
  const id = image.config_digest;
  const existed = docker('image', 'ls', '--quiet', '--no-trunc')
    .split(/\r?\n/)
    .includes(id);
  docker('load', '-i', join(dir, 'load.tar'));
  if (!existed) cleanup.unshift(['image', 'rm', id]);
  rmSync(join(dir, 'load.tar'));
  const loaded = JSON.parse(docker('image', 'inspect', id))[0];
  verifyLoaded(loaded, image);
  verifyLabels(loaded.Config.Labels, context);
}

async function wait(label, probe) {
  for (let i = 0; i < 60; i++) {
    try {
      probe();
      return;
    } catch {
      await delay(1500);
    }
  }
  throw new Error(`Нет готовности: ${label}`);
}

export async function smoke(dir, context) {
  const checked = images(dir, context);
  const net = `fnf-${randomUUID()}`;
  const password = randomUUID();
  const cleanup = [];
  const common = ['-e', 'FNF_SERVER_MODE=stage'];
  const origins = [
    '-e',
    'FNF_AUTH_WEB_ORIGIN=https://web.invalid',
    '-e',
    'FNF_INTERNAL_API_ORIGIN=http://api:3400',
  ];
  const credentials = { migrator: randomUUID(), runtime: randomUUID() };
  const db = (role) => [
    '-e',
    `FNF_DATABASE_URL=postgresql://${role}:${credentials[role]}@db:5432/fanfy_stage`,
  ];
  const run = ['run', '--network', net];
  function start(name, ...args) {
    const id = docker(...run, '-d', '--network-alias', name, ...args);
    cleanup.unshift(['rm', '-fv', id]);
    if (name !== 'db') {
      assert.notEqual(docker('exec', id, 'id', '-u'), '0');
      assert.equal(
        docker('inspect', '--format', '{{.Image}}', id),
        checked[name].config_digest,
      );
    }
    return id;
  }
  try {
    const remaining = { bytes: 4 * 1024 ** 3 };
    for (const [name, image] of Object.entries(checked)) {
      budget(dir, `load-${name}`, 2 * 1024 ** 3);
      await load(join(dir, name), image, cleanup, remaining, context);
    }
    docker('network', 'create', '--internal', net);
    cleanup.unshift(['network', 'rm', net]);
    const postgres = start(
      'db',
      '--tmpfs',
      '/var/lib/postgresql/data',
      '-e',
      'POSTGRES_DB=fanfy_stage',
      '-e',
      `POSTGRES_PASSWORD=${password}`,
      pg,
    );
    await wait('PostgreSQL', () =>
      docker(
        'exec',
        postgres,
        'pg_isready',
        '-h',
        '127.0.0.1',
        '-U',
        'postgres',
        '-d',
        'fanfy_stage',
      ),
    );
    const sql = (query) =>
      docker(
        'exec',
        postgres,
        'psql',
        '-XAtq',
        '-v',
        'ON_ERROR_STOP=1',
        '-U',
        'postgres',
        '-d',
        'fanfy_stage',
        '-c',
        query,
      );
    sql(`CREATE ROLE migrator LOGIN PASSWORD '${credentials.migrator}';
      CREATE ROLE runtime LOGIN PASSWORD '${credentials.runtime}';
      ALTER DATABASE fanfy_stage OWNER TO migrator;
      REVOKE CREATE,TEMPORARY ON DATABASE fanfy_stage FROM PUBLIC;
      REVOKE CREATE ON SCHEMA public FROM PUBLIC;`);
    const api = (role) => [
      ...common,
      ...db(role),
      ...origins,
      checked.api.config_digest,
    ];
    for (const script of [
      'server:db:migrate',
      'server:dictionary:seed',
      'stage:seed',
      'server:counters:check',
    ]) {
      docker(...run, '--rm', ...api('migrator'), 'npm', 'run', script);
    }
    sql(`GRANT USAGE ON SCHEMA public,fanfy_jobs TO runtime;
      GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public,fanfy_jobs TO runtime;
      GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public,fanfy_jobs TO runtime;
      REVOKE ALL ON public."_prisma_migrations",fanfy_jobs.version FROM runtime;
      GRANT SELECT ON fanfy_jobs.version TO runtime;
      SET ROLE runtime;
      DO $$ BEGIN
        BEGIN CREATE TABLE public.deny_ddl(i int); RAISE EXCEPTION 'DDL';
        EXCEPTION WHEN insufficient_privilege THEN NULL; END;
        BEGIN CREATE TABLE fanfy_jobs.deny_ddl(i int); RAISE EXCEPTION 'DDL';
        EXCEPTION WHEN insufficient_privilege THEN NULL; END;
      END $$;`);
    // pg_dump генерирует случайную пару команд restrict/unrestrict.
    const schema = () =>
      digest(
        docker(
          'exec',
          postgres,
          'pg_dump',
          '-U',
          'postgres',
          '--schema-only',
          'fanfy_stage',
        ).replace(/^\\(?:un)?restrict .*$/gm, ''),
      );
    const before = schema();
    start('api', ...api('runtime'));
    const worker = start(
      'worker',
      ...common,
      ...db('runtime'),
      checked.worker.config_digest,
    );
    const web = start(
      'web',
      ...common,
      ...origins,
      '-e',
      'FNF_SEO_INDEXING=0',
      checked.web.config_digest,
    );
    await wait('Web → API и очереди', () =>
      docker(
        'exec',
        web,
        'node',
        '-e',
        `
      const get=async url=>{
        const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(5000)});
        if(r.status!==200)throw Error();
        return r;
      };
      await get(process.env.FNF_INTERNAL_API_ORIGIN+'/ready');
      const local=path=>get('http://127.0.0.1:3000'+path);
      const health=await (await local('/api/health/')).json();
      const html=await (await local('/library/')).text();
      const robots=await (await local('/robots.txt')).text();
      if(!health.ok||health.commit!==${JSON.stringify(context.sha)}||
        !html.includes('noindex')||!html.includes('href="/stories/')||
        !robots.includes('Disallow: /'))throw Error();
    `,
      ),
    );
    await wait('Worker', () =>
      docker(
        'exec',
        worker,
        'node',
        '-e',
        `
      const age=Date.now()-require('fs').statSync('/tmp/worker-ready').mtimeMs;
      if(age<0||age>=45000)throw Error();
    `,
      ),
    );
    assert.equal(schema(), before);
    return checked;
  } finally {
    let failed = false;
    for (const args of cleanup) {
      try {
        docker(...args);
      } catch {
        failed = true;
      }
    }
    if (failed) throw Error('Проверьте очистку временного окружения CI.');
  }
}
