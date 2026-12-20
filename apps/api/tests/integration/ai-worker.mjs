import { fork } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';
import { workerState } from '../../../../packages/backend/dist/admin/monitor.js';
import { generationQueue } from '@fanfy/backend/authoring';
import { browserOrigin } from './ai-browser.mjs';
export async function workerChecks(t, db, start, queue, headers) {
  const requests = [];
  const server = createServer((req, res) => {
    requests.push(req.url);
    res.on('error', () => {});
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const children = new Set();
  async function stop(child) {
    if (child.exitCode === null && child.signalCode === null) {
      const exit = once(child, 'exit');
      child.kill('SIGKILL');
      await exit;
    }
    children.delete(child);
  }
  t.after(async () => {
    await Promise.all([...children].map(stop));
    server.closeAllConnections();
    server.close();
  });
  async function until(check) {
    for (let i = 0; i < 300; i++) {
      if (await check()) return;
      await setTimeout(50);
    }
    assert.fail('Не получен сигнал Worker');
  }
  function run(
    mode = '',
    operation = '',
    key = process.env.FNF_AI_MASTER_KEY,
    port,
  ) {
    const child = fork(
      new URL(
        port ? '../../dist/main.js' : '../../../worker/dist/main.js',
        import.meta.url,
      ),
      [],
      {
        execArgv: port
          ? []
          : [
              '--import',
              new URL('./worker-transport.mjs', import.meta.url).href,
            ],
        env: {
          ...process.env,
          FNF_DEV_FIRST_CHAPTER: '',
          FNF_AI_MASTER_KEY: key,
          ...(port ? { FNF_API_PORT: port } : {}),
          QA_PORT: String(server.address().port),
          QA_STOP: mode,
          QA_OPERATION: operation,
        },
        silent: true,
      },
    );
    children.add(child);
    let output = '';
    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (data) => {
        output += data;
      });
    child.on('message', (message) => {
      if (message === 'claim') child.claimed = true;
    });
    child.output = () => output;
    return child;
  }
  for (const mode of ['claim', 'sent']) {
    await t.test(`R2: остановка Worker ${mode}`, async () => {
      const { operation } = await start();
      const id = operation.id,
        before = requests.length;
      const child = run(mode, id);
      await until(() =>
        mode === 'claim' ? child.claimed : requests.length > before,
      );
      await stop(child);
      const call = await db.aiCall.findUniqueOrThrow({ where: { id } });
      assert.equal(call.status, 'running');
      assert.ok(call.deadline);
      assert.equal(Boolean(call.sent), mode === 'sent');
      const delivery = await queue.send(
        generationQueue,
        { operationId: id },
        { priority: 100 },
      );
      const pair = [run(), run()];
      await until(() =>
        pair.every((c) => c.output().includes('Worker готов:')),
      );
      await until(
        async () =>
          (await queue.getJobById(generationQueue, delivery))?.state ===
          'completed',
      );
      assert.equal(
        (await db.generationOperation.findUniqueOrThrow({ where: { id } }))
          .status,
        'running',
      );
      await db.$transaction(async (tx) => {
        await tx.$executeRaw`UPDATE "GenerationOperation" SET "leaseUntil"=now()-interval '1 second' WHERE id=${id}::uuid`;
        await tx.$executeRaw`UPDATE "AiCall" SET deadline=now()-interval '1 second' WHERE id=${id}::uuid`;
      });
      await until(
        async () =>
          (await db.chapterLedger.count({
            where: { operationId: id, kind: 'release' },
          })) === 1,
      );
      await Promise.all(pair.map(stop));
      const closed = await db.aiCall.findUniqueOrThrow({ where: { id } });
      assert.equal(requests.length - before, Number(mode === 'sent'));
      assert.equal(closed.actual, null);
      assert.equal(closed.status, mode === 'claim' ? 'cancelled' : 'unknown');
      assert.equal(
        await db.aiCall.count({
          where: { operationId: id, background: true, status: 'cancelled' },
        }),
        1,
      );
    });
  }
  const master = process.env.FNF_AI_MASTER_KEY;
  const invalid = 'qa-invalid-master-format';
  for (const [name, key, apiKey, expected] of [
    ['без секрета Worker', '', master, 'partial'],
    ['формат Worker', invalid, master, 'error'],
    ['без секрета API', master, '', 'partial'],
    ['формат API', master, invalid, 'error'],
    ['разные секреты', randomBytes(32).toString('base64'), master, 'error'],
    ['совпадение', master, master, 'ready'],
  ]) {
    await t.test(`R3: сигнал ${name}`, async () => {
      await db.$executeRaw`UPDATE "WorkerSignal" SET seen=now()-interval '2 minutes'`;
      const origin = await browserOrigin();
      const api = run('', '', apiKey, new URL(origin).port);
      const child = run('', '', key);
      await until(
        async () =>
          api.output().includes('API готов:') &&
          child.output().includes('Worker готов:') &&
          ['online', 'disabled'].includes((await workerState(db)).state),
      );
      await stop(child);
      const res = await fetch(origin + '/api/admin/query', {
        method: 'POST',
        headers,
        body: JSON.stringify({ section: 'monitor' }),
      });
      assert.equal(res.status, 200);
      const response = await res.json();
      await stop(api);
      const signal = response.worker;
      for (const [proc, value] of [
        [api, apiKey],
        [child, key],
      ]) {
        const log = proc.output();
        assert.ok(
          log.includes(
            !value
              ? 'секрет отсутствует'
              : value === invalid
                ? 'ошибка формата секрета'
                : 'формат секрета проверен',
          ),
        );
        if (value)
          assert.ok(
            !log.includes(value) && !JSON.stringify(response).includes(value),
          );
      }
      assert.ok(!('aiProof' in signal));
      assert.equal(signal.ai, expected);
      await db.$executeRaw`UPDATE "WorkerSignal" SET seen=now()-interval '2 minutes'`;
      assert.equal((await workerState(db)).ai, 'partial');
    });
  }
}
