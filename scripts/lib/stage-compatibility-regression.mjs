import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { docker } from './local-docker.mjs';
import { testCompatibility } from './stage-compatibility.mjs';

export function testCompatibilityRefusal(api) {
  const mutations = [
    {
      name: 'Потеря владения при upgrade',
      source:
        '\n_previous_initialize = initialize\n' +
        'def initialize():\n' +
        '    _previous_initialize()\n' +
        '    with connect() as db:\n' +
        '        db.execute("DELETE FROM story_account_owners")\n',
      replace: null,
      expected: /AssertionError: Bootstrap\/migration lost rows/,
    },
    {
      name: 'Несовместимая запись только после rollback',
      source:
        '\n_previous_initialize = initialize\n' +
        'def initialize():\n' +
        '    _previous_initialize()\n' +
        '    with connect() as db:\n' +
        '        if "compat_writer" not in {r["name"] for r in db.execute("PRAGMA table_info(stories)")}:\n' +
        '            db.execute("ALTER TABLE stories ADD COLUMN compat_writer INTEGER NOT NULL DEFAULT 0")\n' +
        '        db.execute("CREATE TRIGGER IF NOT EXISTS require_new_writer BEFORE INSERT ON stories WHEN NEW.compat_writer=0 BEGIN SELECT RAISE(FAIL, \'old writer incompatible\'); END")\n',
      replace: [
        'INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES(?,?,?,?,?,?,?)',
        'INSERT INTO stories(title,language,fandom,world,characters,tags,favorite,compat_writer) VALUES(?,?,?,?,?,?,?,1)',
      ],
      expected: /AssertionError: \('POST', 'stories', 500, 201\)/,
    },
  ];
  for (const sql of [
    "UPDATE stories SET title='corrupted by final bootstrap' WHERE id>4",
    "UPDATE chapters SET body='corrupted by final bootstrap' WHERE story_id>4",
    'UPDATE stories SET revision=revision+1 WHERE id>4',
    'DELETE FROM story_account_owners WHERE story_id>4',
  ]) {
    mutations.push({
      name: `Повреждение только финальным launcher: ${sql}`,
      path: '/app/ops/stage/bootstrap.py',
      previous: true,
      source: '',
      replace: [
        '    public = prepare_database(server)\n',
        '    public = prepare_database(server)\n' +
          '    import json\n' +
          '    state_file = common.DATA / "qa-state.json"\n' +
          '    if state_file.exists() and len(json.loads(state_file.read_text())["stories"]) == 3:\n' +
          '        with server.connect() as db:\n' +
          `            db.execute(${JSON.stringify(sql)})\n`,
      ],
      expected:
        /AssertionError: Bootstrap\/migration (changed persisted data|lost rows)/,
    });
  }
  for (const kind of ['expired', 'revoked']) {
    mutations.push({
      name: `Восстановление ранее запрещённой сессии: ${kind}`,
      source:
        '\n_previous_initialize = initialize\n' +
        'def initialize():\n' +
        '    _previous_initialize()\n' +
        '    import json, hashlib\n' +
        '    from pathlib import Path\n' +
        '    state_file = Path("/data/qa-state.json")\n' +
        '    if state_file.exists():\n' +
        '        with connect() as db:\n' +
        '            for saved in json.loads(state_file.read_text())["rejectedSessions"]:\n' +
        `                if saved["kind"] == ${JSON.stringify(kind)}:\n` +
        '                    db.execute("INSERT OR REPLACE INTO oidc_sessions(token_hash,subject,expires) VALUES(?,?,?)", (hashlib.sha256(saved["token"].encode()).hexdigest(), "synthetic-compat-owner", 9999999999))\n',
      replace: null,
      expected:
        /AssertionError: Migration (extended expired session|restored revoked session)/,
    });
  }
  for (const mutation of mutations) testMutation(api, mutation);
}

function testMutation(api, mutation) {
  const directory = mkdtempSync(join(tmpdir(), 'fanfy-stage-bad-migration-'));
  const bad = `fanfy-stage-bad-migration:${randomUUID()}`;
  let built = false;
  try {
    // Собственный одноразовый QA-образ, не изменение runtime/снимка в репозитории.
    const replace = mutation.replace
      ? `; assert ${JSON.stringify(mutation.replace[0])} in text; text=text.replace(${JSON.stringify(mutation.replace[0])},${JSON.stringify(mutation.replace[1])})`
      : '';
    const code = `from pathlib import Path; p=Path(${JSON.stringify(mutation.path ?? '/app/backend/server.py')}); text=p.read_text()${replace}; p.write_text(text+${JSON.stringify(mutation.source)})`;
    writeFileSync(
      join(directory, 'Dockerfile'),
      `FROM ${api}\nRUN ${JSON.stringify(['python', '-B', '-c', code])}\n`,
    );
    docker(['build', '--pull=false', '-t', bad, directory]);
    built = true;
    assert.throws(
      () =>
        testCompatibility(
          { api: mutation.previous ? bad : api, composeSha256: '0'.repeat(64) },
          { api: mutation.previous ? api : bad, composeSha256: '0'.repeat(64) },
          'a'.repeat(40),
        ),
      mutation.expected,
    );
    console.log(
      `Compatibility regression: ${mutation.name} — отклонено, отчёт не выдан.`,
    );
  } finally {
    if (built) docker(['image', 'rm', bad]);
    rmSync(directory, { recursive: true, force: true });
  }
}
