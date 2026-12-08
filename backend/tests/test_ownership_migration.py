"""Migration regressions seed the actual old schema in a separate process."""
import json
from pathlib import Path
import subprocess
import sys
import uuid

import credit_ledger
import generation
import ownership
import server
from test_account_ownership import BackendCase


LEGACY_SEED = """
import hashlib, os, sys
from pathlib import Path
import server, credit_ledger
server.DB = Path(sys.argv[1])
server.initialize()
with server.connect() as db:
    a = credit_ledger.get_or_create(db, 'synthetic-account-a')
    b = credit_ledger.get_or_create(db, 'synthetic-account-b')
    owner = hashlib.sha256(('a'*64).encode()).hexdigest()
    sid = db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite,revision) VALUES('Legacy','ru','f','world','[]','[]',0,7)").lastrowid
    cid = db.execute("INSERT INTO chapters(story_id,title,body,prompt,revision) VALUES(?,'Old chapter','Old prose','PRIVATE_OLD_PROMPT',3)", (sid,)).lastrowid
    db.execute('INSERT INTO story_owners VALUES(?,?)', (sid,owner))
    db.execute('INSERT INTO account_stories VALUES(?,?)', (sid,a))
    db.execute('INSERT INTO story_transfers VALUES(?,?,?,?)', (sid,owner,'b'*64,9999999999))
    db.execute('INSERT INTO story_creation_requests VALUES(?,?,?,?,?)', (owner,sys.argv[2],'old-fingerprint',sid,'OLD_INITIAL'))
    payload = '{"kind":"regenerate","prompt":"","requestId":"' + sys.argv[3] + '"}'
    jid = db.execute("INSERT INTO generation_jobs(story_id,request_id,title,prompt,snapshot,provider,state,chapter_id,kind,owner_hash,target_id,request_payload,account_id) VALUES(?,?,'Candidate','','','fixture','done',?,'regenerate',?,?,?,?)", (sid,sys.argv[3],cid,owner,cid,payload,a)).lastrowid
    db.execute("INSERT INTO generation_candidates(id,story_id,target_id,title,body,prompt,owner_hash,memory) VALUES(?,?,?,'Candidate','Candidate prose','CANDIDATE_PROMPT',?,'')", (jid,sid,cid,owner))
    db.execute("INSERT INTO generation_successes VALUES(?,?,date('now'))", (jid,owner))
    db.execute('BEGIN IMMEDIATE')
    assert credit_ledger.reserve_in_transaction(db,a,'job:'+str(jid))
    credit_ledger.finish_in_transaction(db,'job:'+str(jid),True)
    db.commit()
"""


class OwnershipMigration(BackendCase):
    def setUp(self):
        super().setUp()
        self.old_creation = str(uuid.uuid4())
        self.old_job = str(uuid.uuid4())
        database = Path(self.temporary.name) / "legacy.sqlite3"
        result = subprocess.run(
            [sys.executable, "-B", "-c", LEGACY_SEED, str(database), self.old_creation, self.old_job],
            cwd=Path(server.__file__).resolve().parents[1] / "vendor" / "fanfy" / "backend",
            capture_output=True, text=True, timeout=10,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        server.DB = database
        # Sessions of the HTTP fixture are recreated for the distinct legacy DB.
        server.initialize()
        with server.connect() as db:
            import oidc
            self.session = oidc.create_session(db, "synthetic-account-a")
            self.second_session = oidc.create_session(db, "synthetic-account-a")
            self.foreign_session = oidc.create_session(db, "synthetic-account-b")

    def assignment(self, account=None):
        with server.connect() as db:
            item = ownership.migration_plan(db)[0]
        return {"storyId": item["storyId"], "accountId": account or self.b,
                "expectedState": item["expectedState"]}

    def apply(self, assignments=None):
        assignments = assignments or [self.assignment()]
        with server.connect() as db:
            ownership.apply_assignments(db, assignments, "Проверено на синтетической базе")

    def archive(self):
        with server.connect() as db:
            tables = ("stories", "chapters", "account_stories", "story_owners",
                      "story_transfers", "story_creation_requests", "credit_entries",
                      "credit_reservations", "generation_jobs", "generation_candidates")
            return {table: [tuple(row) for row in db.execute("SELECT * FROM " + table)]
                    for table in tables}

    def test_initialization_preserves_legacy_rows_and_never_adopts_account_hint(self):
        before = self.archive()
        server.initialize()
        server.initialize()
        self.assertEqual(before, self.archive())
        self.assertEqual(self.request("GET", "account/stories")[1], [])
        self.assertEqual(self.request("PUT", "stories/1", self.metadata, revision=7, client="a" * 64)[0], 403)
        with server.connect() as db:
            plan = ownership.migration_plan(db)
            self.assertEqual(plan[0]["linkedAccountId"], self.a)
            self.assertFalse(ownership.owns(db, 1, self.a))
            self.assertFalse(ownership.owns(db, 1, self.b))

    def test_explicit_migration_can_resolve_stale_link_without_changing_content_or_payer(self):
        before = self.archive()
        self.apply()
        self.assertEqual(before, self.archive())
        server.initialize()
        self.assertEqual(self.request("GET", "account/stories")[1], [])
        self.assertEqual(len(self.request("GET", "account/stories", session="foreign")[1]), 1)
        self.assertEqual(self.request("PUT", "stories/1", self.metadata, revision=7)[0], 403)
        self.assertEqual(self.request("PUT", "stories/1", self.metadata, revision=7, session="foreign")[0], 200)
        with server.connect() as db:
            self.assertEqual(credit_ledger.balance(db, self.a), 9)
            self.assertEqual(credit_ledger.balance(db, self.b), 10)
            self.assertEqual(db.execute("SELECT count(*) FROM ownership_migration_audit").fetchone()[0], 1)
            self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0], "ok")
            self.assertEqual(list(db.execute("PRAGMA foreign_key_check")), [])

    def test_stale_preview_is_rejected_even_without_revision_increment(self):
        assignment = self.assignment()
        with server.connect() as db:
            db.execute("UPDATE story_owners SET owner_hash=?", ("c" * 64,))
        with self.assertRaisesRegex(ValueError, "state changed"):
            self.apply([assignment])
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM story_account_owners").fetchone()[0], 0)

    def test_batch_is_atomic_and_existing_owner_is_never_overwritten(self):
        assignment = self.assignment()
        invalid = {**assignment, "storyId": 999}
        with self.assertRaises(ValueError):
            self.apply([assignment, invalid])
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM ownership_migration_audit").fetchone()[0], 0)
            self.assertFalse(ownership.owns(db, 1, self.b))
        self.apply([assignment])
        with self.assertRaisesRegex(ValueError, "already has"):
            self.apply([assignment])

    def test_migration_requires_existing_account_and_explicit_valid_assignments(self):
        for assignment in ({**self.assignment(), "accountId": 999},
                           {**self.assignment(), "accountId": True},
                           {**self.assignment(), "expectedState": "invalid"}):
            with self.subTest(assignment=assignment):
                with self.assertRaises(ValueError):
                    self.apply([assignment])

    def test_active_jobs_block_migration_and_unowned_jobs_are_not_claimed(self):
        with server.connect() as db:
            db.execute("UPDATE generation_jobs SET state='queued'")
        assignment = self.assignment()
        with self.assertRaisesRegex(ValueError, "active jobs"):
            self.apply([assignment])
        self.write_security(True)
        with server.connect() as db:
            self.assertIsNone(generation.claim(db, "fixture"))
            self.assertEqual(db.execute("SELECT state FROM generation_jobs").fetchone()[0], "queued")

    def test_old_creation_request_cannot_be_replayed_as_new_story(self):
        payload = {**self.metadata, "prompt": "", "requestId": self.old_creation}
        for session in ("own", "foreign"):
            self.assertEqual(self.request("POST", "stories", payload, session=session)[0], 409)
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM stories").fetchone()[0], 1)

    def test_old_job_replay_does_not_reassign_its_payer(self):
        self.apply()
        payload = {"kind": "regenerate", "prompt": "", "requestId": self.old_job}
        self.assertEqual(self.request("POST", "stories/1/generate", payload, session="foreign")[0], 409)
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT account_id FROM generation_jobs").fetchone()[0], self.a)
            self.assertEqual(credit_ledger.balance(db, self.a), 9)
            self.assertEqual(credit_ledger.balance(db, self.b), 10)

    def test_explicit_owner_can_recover_archived_initial_instruction(self):
        with server.connect() as db:
            db.execute("DELETE FROM generation_candidates")
            db.execute("DELETE FROM chapters")
            db.execute("UPDATE generation_jobs SET state='failed'")
        self.assertNotIn("initialRequest", self.request("GET", "stories/1/generation")[1])
        self.apply()
        own = self.request("GET", "stories/1/generation", session="foreign")[1]
        self.assertEqual(own["initialRequest"], {"requestId": self.old_creation, "prompt": "OLD_INITIAL"})
        self.assertNotIn("initialRequest", self.request("GET", "stories/1/generation")[1])

    def test_running_legacy_job_cannot_finish_without_account_ownership(self):
        with server.connect() as db:
            db.execute("DELETE FROM generation_candidates")
            db.execute("UPDATE generation_jobs SET state='running'")
            job = dict(db.execute("SELECT * FROM generation_jobs").fetchone())
            with self.assertRaisesRegex(ValueError, "reconciliation"):
                generation.finish(db, job, "Must not replace prose")
            self.assertEqual(db.execute("SELECT body FROM chapters").fetchone()[0], "Old prose")
            self.assertEqual(db.execute("SELECT state FROM generation_jobs").fetchone()[0], "running")

    def test_candidate_uses_new_owner_without_rewriting_historical_payer(self):
        self.apply()
        payload = {"candidateId": 1, "decision": "accept"}
        self.assertEqual(self.request("POST", "stories/1/decision", payload)[0], 403)
        self.assertEqual(self.request("POST", "stories/1/decision", payload, session="foreign")[0], 200)
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT body FROM chapters WHERE id=1").fetchone()[0], "Candidate prose")
            self.assertEqual(credit_ledger.balance(db, self.a), 9)
            self.assertEqual(credit_ledger.balance(db, self.b), 10)
            self.assertEqual(db.execute("SELECT account_id FROM generation_jobs").fetchone()[0], self.a)

    def test_new_jobs_work_with_legacy_not_null_hash_columns(self):
        self.apply()
        self.assertEqual(self.request("POST", "stories/1/decision",
                                     {"candidateId": 1, "decision": "reject"}, session="foreign")[0], 200)
        self.write_security(True)
        import os
        os.environ["FANFY_GENERATION"] = "fixture"
        payload = {"kind": "regenerate", "prompt": "", "requestId": str(uuid.uuid4())}
        self.assertEqual(self.request("POST", "stories/1/generate", payload, session="foreign")[0], 202)
        with server.connect() as db:
            job = generation.claim(db, "fixture")
            generation.finish(db, job, "New candidate", title="New title")
            self.assertEqual(credit_ledger.balance(db, self.a), 9)
            self.assertEqual(credit_ledger.balance(db, self.b), 9)
            self.assertEqual(db.execute("SELECT owner_hash FROM generation_candidates").fetchone()[0], "")
            successes = list(db.execute("SELECT owner_hash,account_id FROM generation_successes ORDER BY job_id"))
            self.assertNotEqual(successes[0]["owner_hash"], "")
            self.assertIsNone(successes[0]["account_id"])
            self.assertEqual(tuple(successes[1]), ("", self.b))

    def test_cli_preview_is_read_only_and_apply_requires_explicit_assignment(self):
        script = Path(server.__file__).with_name("migrate_ownership.py")
        with server.connect() as db:
            before = "\n".join(db.iterdump())
        preview = subprocess.run([sys.executable, "-B", str(script), "--database", str(server.DB)],
                                 capture_output=True, text=True, timeout=10)
        self.assertEqual(preview.returncode, 0, preview.stderr)
        self.assertEqual(json.loads(preview.stdout)[0]["linkedAccountId"], self.a)
        with server.connect() as db:
            self.assertEqual(before, "\n".join(db.iterdump()))
        assignments = Path(self.temporary.name) / "assignments.json"
        assignments.write_text(json.dumps([self.assignment()]))
        applied = subprocess.run([
            sys.executable, "-B", str(script), "--database", str(server.DB),
            "--assignments", str(assignments), "--apply", "--reason", "Synthetic reviewed migration",
        ], capture_output=True, text=True, timeout=10)
        self.assertEqual(applied.returncode, 0, applied.stderr)
        self.assertEqual(json.loads(applied.stdout), {"applied": 1})
