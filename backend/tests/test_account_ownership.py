"""Real HTTP regressions against temporary synthetic databases, without OAuth."""
import concurrent.futures
import http.client
import json
import os
from pathlib import Path
import tempfile
import threading
import unittest
from unittest.mock import patch
import uuid

import credit_ledger
import generation
import oidc
import security_limits
import server
from test_server_helpers import access_policy as make_policy


class BackendCase(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        directory = Path(self.temporary.name)
        self.policy = make_policy(directory, [1, 2], [])
        self.security = directory / "security.json"
        self.write_security(False)
        environment = patch.dict(os.environ, {
            "FANFY_ACCESS_POLICY": self.policy,
            "FANFY_SECURITY_POLICY": str(self.security),
            "FANFY_GENERATION": "off",
        }, clear=True)
        environment.start()
        self.addCleanup(environment.stop)
        database = patch.object(server, "DB", directory / "test.sqlite3")
        database.start()
        self.addCleanup(database.stop)
        origin = patch.object(server, "ORIGIN", "http://account-ownership.test")
        origin.start()
        self.addCleanup(origin.stop)
        server.initialize()
        with server.connect() as db:
            self.a = credit_ledger.get_or_create(db, "synthetic-account-a")
            self.b = credit_ledger.get_or_create(db, "synthetic-account-b")
            self.session = oidc.create_session(db, "synthetic-account-a")
            self.second_session = oidc.create_session(db, "synthetic-account-a")
            self.foreign_session = oidc.create_session(db, "synthetic-account-b")
        self.httpd = server.BoundedHTTPServer(("127.0.0.1", 0), server.Handler)
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.stop_server)
        self.metadata = {
            "title": "Синтетическая история", "language": "ru", "fandom": "",
            "world": "", "characters": [], "tags": [], "favorite": False,
        }

    def stop_server(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join()

    def write_security(self, enabled, **limits):
        self.security.write_text(json.dumps({
            **security_limits.DEFAULT_POLICY, "enabled": enabled, **limits,
        }))

    def request(self, method, path, data=None, session="own", revision=None,
                client=None, origin=None, extra_headers=()):
        tokens = {"own": self.session, "second": self.second_session,
                  "foreign": self.foreign_session, None: None}
        token = tokens.get(session, session)
        connection = http.client.HTTPConnection(
            "127.0.0.1", self.httpd.server_port, timeout=5,
        )
        try:
            connection.putrequest(method, "/fanfy/api/" + path)
            connection.putheader("Origin", origin or server.ORIGIN)
            connection.putheader("Content-Type", "application/json")
            if token is not None:
                connection.putheader("X-Fanfy-Session", token)
            if revision is not None:
                connection.putheader("If-Match", str(revision))
            if client is not None:
                connection.putheader("X-Fanfy-Client", client)
            for name, value in extra_headers:
                connection.putheader(name, value)
            body = json.dumps(data).encode() if data is not None else b""
            connection.putheader("Content-Length", str(len(body)))
            connection.endheaders(body)
            response = connection.getresponse()
            raw = response.read()
            self.assertEqual(response.getheader("Cache-Control"), "no-store")
            return response.status, json.loads(raw) if raw else None
        finally:
            connection.close()

    def create(self, **overrides):
        status, result = self.request("POST", "stories", {
            **self.metadata, **overrides,
        })
        self.assertEqual(status, 201, result)
        return result

    def publish(self, sid):
        make_policy(Path(self.temporary.name), [1, 2], [sid])


class AccountOwnership(BackendCase):
    def test_runtime_modules_are_loaded_from_developed_backend(self):
        root = Path(__file__).resolve().parents[1]
        self.assertEqual(Path(server.__file__).resolve().parent, root)
        self.assertEqual(Path(generation.__file__).resolve().parent, root)

    def test_creation_needs_no_browser_key_and_binds_account(self):
        created = self.create()
        self.assertEqual(created["chapters"], [])
        self.assertEqual(self.request("GET", "account/stories", session="second")[1], [created])
        self.assertEqual(self.request("GET", "account/stories", session="foreign"), (200, []))

    def test_same_account_can_edit_from_another_browser_session(self):
        created = self.create()
        status, edited = self.request("PUT", f"stories/{created['id']}",
                                      self.metadata, session="second", revision=0)
        self.assertEqual(status, 200)
        self.assertEqual(edited["revision"], 1)

    def test_foreign_account_cannot_edit_even_with_same_browser_key(self):
        created = self.create()
        for key in (None, "a" * 64, "invalid"):
            self.assertEqual(self.request("PUT", f"stories/{created['id']}",
                                         self.metadata, session="foreign",
                                         revision=0, client=key)[0], 403)
        self.assertEqual(self.request("DELETE", f"stories/{created['id']}",
                                     session="foreign", revision=0)[0], 403)

    def test_browser_key_is_ignored_and_does_not_replace_login(self):
        created = self.create()
        path = f"stories/{created['id']}"
        self.assertEqual(self.request("PUT", path, self.metadata, session=None,
                                     client="a" * 64, revision=0)[0], 401)
        self.assertEqual(self.request("PUT", path, self.metadata, client="invalid",
                                     revision=0)[0], 200)

    def test_client_supplied_account_ids_cannot_choose_story_owner(self):
        created = self.create(accountId=self.b, account_id=self.b, google_sub="synthetic-account-b")
        self.assertEqual(len(self.request("GET", "account/stories")[1]), 1)
        self.assertEqual(self.request("GET", "account/stories", session="foreign")[1], [])
        self.assertEqual(self.request("PUT", f"stories/{created['id']}",
                                     {**self.metadata, "accountId": self.b},
                                     revision=0, session="foreign")[0], 403)

    def test_sessions_must_be_live_allowed_and_unambiguous(self):
        for state in ("unknown", "expired", "revoked", "denied", "duplicate"):
            with self.subTest(state=state):
                with server.connect() as db:
                    token = oidc.create_session(db, "synthetic-account-a")
                    if state == "expired":
                        db.execute("UPDATE oidc_sessions SET expires=0 WHERE token_hash=?", (oidc.digest(token),))
                    elif state == "revoked":
                        oidc.logout(db, token)
                extras = ()
                if state == "unknown":
                    token = "unknown"
                if state == "denied":
                    make_policy(Path(self.temporary.name), [2], [])
                if state == "duplicate":
                    extras = (("X-Fanfy-Session", token),)
                try:
                    self.assertEqual(self.request("POST", "stories", self.metadata,
                                                 session=token, extra_headers=extras)[0], 401)
                finally:
                    make_policy(Path(self.temporary.name), [1, 2], [])
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM stories").fetchone()[0], 0)

    def test_origin_revision_and_manual_chapter_protections_remain(self):
        created = self.create()
        path = f"stories/{created['id']}"
        self.assertEqual(self.request("PUT", path, self.metadata, revision=0,
                                     origin="http://foreign.test")[0], 403)
        self.assertEqual(self.request("PUT", path, self.metadata)[0], 428)
        self.assertEqual(self.request("PUT", path, self.metadata, revision="bad")[0], 400)
        self.assertEqual(self.request("PUT", path, self.metadata, revision=1)[0], 409)
        self.assertEqual(self.request("POST", path + "/chapters", {"title": "Manual"})[0], 403)
        self.assertEqual(self.request("PUT", path + "/chapters/1", {}, revision=0)[0], 403)

    def test_creation_replay_is_scoped_to_account_not_browser(self):
        payload = {**self.metadata, "prompt": "", "requestId": str(uuid.uuid4())}
        status, first = self.request("POST", "stories", payload)
        self.assertEqual(status, 201)
        status, again = self.request("POST", "stories", payload, session="second", client="different")
        self.assertEqual(status, 200)
        self.assertEqual(first["id"], again["id"])
        self.assertEqual(self.request("POST", "stories", {**payload, "title": "Changed"})[0], 409)
        status, foreign = self.request("POST", "stories", payload, session="foreign")
        self.assertEqual(status, 201)
        self.assertNotEqual(first["id"], foreign["id"])
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM generation_jobs").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT count(*) FROM credit_reservations").fetchone()[0], 0)

    def test_concurrent_replay_creates_one_story(self):
        payload = {**self.metadata, "prompt": "", "requestId": str(uuid.uuid4())}
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda session: self.request("POST", "stories", payload, session=session),
                                    ("own", "second")))
        self.assertEqual(sorted(status for status, _ in results), [200, 201])
        self.assertEqual(results[0][1]["id"], results[1][1]["id"])

    def test_no_owner_information_is_published_to_other_readers(self):
        created = self.create(prompt="PRIVATE_INITIAL_PROMPT", requestId=str(uuid.uuid4()))
        sid = created["id"]
        self.assertEqual(self.request("GET", f"stories/{sid}", session=None)[0], 404)
        self.publish(sid)
        for session in (None, "foreign"):
            status, state = self.request("GET", f"stories/{sid}/generation", session=session)
            self.assertEqual(status, 200)
            self.assertFalse(state["owner"])
            self.assertFalse(state["available"])
            self.assertIsNone(state["job"])
            self.assertIsNone(state["uncertain"])
            self.assertNotIn("initialRequest", state)
            self.assertNotIn("PRIVATE_INITIAL_PROMPT", json.dumps(state))
        state = self.request("GET", f"stories/{sid}/generation", session="second")[1]
        self.assertTrue(state["owner"])
        self.assertEqual(state["initialRequest"]["prompt"], "PRIVATE_INITIAL_PROMPT")

    def test_transfer_routes_are_removed(self):
        sid = self.create()["id"]
        self.assertEqual(self.request("POST", f"stories/{sid}/transfer", {})[0], 404)
        self.assertEqual(self.request("POST", "transfer/redeem", {"token": "a" * 64})[0], 404)

    def test_missing_policy_fails_closed(self):
        Path(self.policy).unlink()
        self.assertEqual(self.request("POST", "stories", self.metadata)[0], 503)

    def test_daily_creation_limit_is_not_bypassed_by_browser_changes(self):
        self.write_security(False, account_creations_per_utc_day=1)
        self.create()
        self.assertEqual(self.request("POST", "stories", self.metadata,
                                     session="second", client="b" * 64)[0], 429)

    def test_fresh_database_does_not_create_browser_ownership_tables(self):
        self.create()
        with server.connect() as db:
            names = {row["name"] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            self.assertTrue({"story_owners", "story_transfers", "story_creation_requests"}.isdisjoint(names))
            for table in ("generation_jobs", "generation_candidates", "generation_successes"):
                self.assertNotIn("owner_hash", {row["name"] for row in db.execute("PRAGMA table_info(" + table + ")")})

    def test_no_automatic_ownership_for_existing_account_links(self):
        with server.connect() as db:
            sid = db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) "
                             "VALUES('Legacy','','','','[]','[]',0)").lastrowid
            db.execute("CREATE TABLE IF NOT EXISTS account_stories "
                       "(story_id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL)")
            db.execute("INSERT INTO account_stories VALUES(?,?)", (sid, self.a))
        server.initialize()
        self.assertEqual(self.request("PUT", f"stories/{sid}", self.metadata, revision=0)[0], 403)
        self.assertEqual(self.request("GET", "account/stories")[1], [])


class AccountGeneration(BackendCase):
    def enqueue(self, sid, kind="next", request_id=None, session="own", prompt=""):
        return self.request("POST", f"stories/{sid}/generate", {
            "kind": kind, "prompt": prompt, "requestId": request_id or str(uuid.uuid4()),
        }, session=session)

    def enable_fixture(self):
        os.environ["FANFY_GENERATION"] = "fixture"
        self.write_security(True)

    def finish_job(self):
        with server.connect() as db:
            job = generation.claim(db, "fixture")
            self.assertIsNotNone(job)
            generation.finish(db, job, "Synthetic generated prose", title="Synthetic chapter")
            return job

    def test_job_replay_survives_new_session_and_keeps_one_credit_hold(self):
        self.enable_fixture()
        sid = self.create()["id"]
        key = str(uuid.uuid4())
        self.assertEqual(self.enqueue(sid, request_id=key)[0], 202)
        self.assertEqual(self.enqueue(sid, request_id=key, session="second")[0], 200)
        self.assertEqual(self.enqueue(sid, request_id=key, prompt="Changed")[0], 409)
        self.assertEqual(self.enqueue(sid, request_id=key, session="foreign")[0], 403)
        with server.connect() as db:
            self.assertEqual(credit_ledger.available(db, self.a), 9)
            self.assertEqual(db.execute("SELECT count(*) FROM generation_jobs").fetchone()[0], 1)
        self.finish_job()
        self.assertEqual(self.enqueue(sid, request_id=key, session="second")[0], 200)
        with server.connect() as db:
            self.assertEqual(credit_ledger.balance(db, self.a), 9)

    def test_candidate_decision_uses_current_account_and_preserves_credit_history(self):
        self.enable_fixture()
        sid = self.create()["id"]
        self.assertEqual(self.enqueue(sid)[0], 202)
        self.finish_job()
        self.assertEqual(self.enqueue(sid, kind="regenerate")[0], 202)
        job = self.finish_job()
        decision = {"candidateId": job["id"], "decision": "accept"}
        self.assertEqual(self.request("POST", f"stories/{sid}/decision", decision, session="foreign")[0], 403)
        self.assertEqual(self.request("POST", f"stories/{sid}/decision", decision, session="second")[0], 200)
        with server.connect() as db:
            self.assertEqual(credit_ledger.balance(db, self.a), 8)
            self.assertEqual(credit_ledger.balance(db, self.b), 10)

    def test_uncertain_job_requires_explicit_owner_acknowledgment(self):
        self.enable_fixture()
        sid = self.create()["id"]
        self.assertEqual(self.enqueue(sid)[0], 202)
        with server.connect() as db:
            job = generation.claim(db, "fixture")
            generation.recover(db, "fixture")
            self.assertEqual(credit_ledger.available(db, self.a), 10)
        self.assertEqual(self.enqueue(sid)[0], 409)
        payload = {"uncertainJobId": job["id"], "acknowledge": "provider_cost_and_no_chapter_stored"}
        self.assertEqual(self.request("POST", f"stories/{sid}/decision", payload, session="foreign")[0], 403)
        self.assertEqual(self.request("POST", f"stories/{sid}/decision", payload, session="second")[0], 200)
        self.assertEqual(self.enqueue(sid, session="second")[0], 202)

    def test_deletion_releases_credit_hold_with_revision_check(self):
        self.enable_fixture()
        sid = self.create()["id"]
        self.assertEqual(self.enqueue(sid)[0], 202)
        self.assertEqual(self.request("DELETE", f"stories/{sid}", revision=1)[0], 409)
        with server.connect() as db:
            self.assertEqual(credit_ledger.available(db, self.a), 9)
        self.assertEqual(self.request("DELETE", f"stories/{sid}", revision=0, session="second")[0], 204)
        with server.connect() as db:
            self.assertEqual(credit_ledger.available(db, self.a), 10)

    def test_generation_account_limit_is_shared_between_sessions(self):
        self.enable_fixture()
        self.write_security(True, account_submissions_per_utc_day=1)
        sid = self.create()["id"]
        self.assertEqual(self.enqueue(sid)[0], 202)
        self.finish_job()
        self.assertEqual(self.enqueue(sid, session="second")[0], 429)

    def test_initial_creation_schedules_and_reserves_exactly_once(self):
        self.enable_fixture()
        payload = {**self.metadata, "prompt": "Synthetic instruction", "requestId": str(uuid.uuid4())}
        status, first = self.request("POST", "stories", payload)
        self.assertEqual(status, 201)
        self.assertEqual(first["generation"]["status"], 202)
        status, again = self.request("POST", "stories", payload, session="second")
        self.assertEqual(status, 200)
        self.assertEqual(first["id"], again["id"])
        self.assertEqual(again["generation"]["status"], 200)
        with server.connect() as db:
            self.assertEqual(credit_ledger.available(db, self.a), 9)
            self.assertEqual(db.execute("SELECT count(*) FROM generation_jobs").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT count(*) FROM admission_events WHERE kind='creation'").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT count(*) FROM admission_events WHERE kind='generation'").fetchone()[0], 1)

    def test_failed_job_releases_hold_and_foreign_reader_never_sees_candidate(self):
        self.enable_fixture()
        sid = self.create()["id"]
        self.assertEqual(self.enqueue(sid)[0], 202)
        self.finish_job()
        self.assertEqual(self.enqueue(sid, kind="regenerate")[0], 202)
        self.finish_job()
        self.assertEqual(self.request("GET", f"stories/{sid}/generation", session="foreign")[0], 404)
        self.publish(sid)
        state = self.request("GET", f"stories/{sid}/generation", session="foreign")[1]
        self.assertFalse(state["owner"])
        self.assertNotIn("candidate", state)
        candidate = self.request("GET", f"stories/{sid}/generation")[1]["candidate"]
        self.assertEqual(self.request("POST", f"stories/{sid}/decision",
                                     {"candidateId": candidate["id"], "decision": "reject"})[0], 200)
        self.assertEqual(self.enqueue(sid)[0], 202)
        with server.connect() as db:
            job = generation.claim(db, "fixture")
            generation.fail(db, job["id"], "failed")
            self.assertEqual(credit_ledger.available(db, self.a), 8)
            self.assertEqual(credit_ledger.balance(db, self.a), 8)
