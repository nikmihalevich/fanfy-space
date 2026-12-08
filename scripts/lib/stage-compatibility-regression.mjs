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
      expected: /AssertionError: \('GET', 'stories\/\d+', 404, 200\)/,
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
    const code = `from pathlib import Path; p=Path('/app/backend/server.py'); text=p.read_text()${replace}; p.write_text(text+${JSON.stringify(mutation.source)})`;
    writeFileSync(
      join(directory, 'Dockerfile'),
      `FROM ${api}\nRUN ${JSON.stringify(['python', '-B', '-c', code])}\n`,
    );
    docker(['build', '--pull=false', '-t', bad, directory]);
    built = true;
    assert.throws(
      () =>
        testCompatibility(
          { api, composeSha256: '0'.repeat(64) },
          { api: bad, composeSha256: '0'.repeat(64) },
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
