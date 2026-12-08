"""Creation without AI is independent of generation mode and safe to replay."""
import concurrent.futures
import uuid

import credit_ledger
import server
from test_account_ownership import BackendCase


class MetadataCreation(BackendCase):
    def payload(self, **overrides):
        return {**self.metadata, "creationMode": "metadata",
                "requestId": str(uuid.uuid4()), "expectedAccountId": self.a, **overrides}

    def test_creates_and_replays_without_queue_or_credit_effects(self):
        payload = self.payload()
        with server.connect() as db:
            balance = credit_ledger.balance(db, self.a)
        first_status, first = self.request("POST", "stories", payload)
        self.assertEqual(first_status, 201)
        self.assertNotIn("generation", first)
        self.assertEqual(first["chapters"], [])
        self.write_security(False, account_creations_per_utc_day=1)
        status, replay = self.request("POST", "stories", payload, session="second")
        self.assertEqual(status, 200)
        self.assertEqual(first, replay)
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM stories").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT count(*) FROM generation_jobs").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT count(*) FROM credit_reservations").fetchone()[0], 0)
            self.assertEqual(credit_ledger.balance(db, self.a), balance)
        self.assertNotIn("initialRequest", self.request(
            "GET", f"stories/{first['id']}/generation")[1])

    def test_metadata_mode_never_enqueues_even_when_generation_is_available(self):
        from unittest.mock import patch
        with patch.dict("os.environ", {"FANFY_GENERATION": "fixture"}):
            status, created = self.request("POST", "stories", self.payload())
        self.assertEqual(status, 201)
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM generation_jobs").fetchone()[0], 0)
        self.assertNotIn("generation", created)

    def test_concurrent_replay_and_changed_payload(self):
        payload = self.payload()
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda session: self.request("POST", "stories", payload, session=session),
                                    ("own", "second")))
        self.assertEqual(sorted(status for status, _ in results), [200, 201])
        self.assertEqual(results[0][1]["id"], results[1][1]["id"])
        self.assertEqual(self.request("POST", "stories", {**payload, "title": "Changed"})[0], 409)

    def test_account_pin_is_a_constraint_not_authorization(self):
        payload = self.payload()
        self.assertEqual(self.request("POST", "stories", payload, session="foreign")[0], 409)
        self.assertEqual(self.request("POST", "stories", payload, session=None)[0], 401)
        self.assertEqual(self.request("POST", "stories", payload, origin="http://foreign.test")[0], 403)
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM stories").fetchone()[0], 0)

    def test_modes_cannot_reuse_each_others_request_identity(self):
        payload = self.payload()
        self.assertEqual(self.request("POST", "stories", payload)[0], 201)
        initial = {**self.metadata, "requestId": payload["requestId"], "prompt": ""}
        self.assertEqual(self.request("POST", "stories", initial)[0], 409)
        initial["requestId"] = str(uuid.uuid4())
        self.assertEqual(self.request("POST", "stories", initial)[0], 201)
        self.assertEqual(self.request("POST", "stories", {
            **payload, "requestId": initial["requestId"],
        })[0], 409)

    def test_rejects_malformed_or_generation_payload(self):
        payload = self.payload()
        for change in ({"creationMode": "unknown"}, {"requestId": "bad"},
                       {"prompt": ""}, {"expectedAccountId": True},
                       {"title": " "}, {"characters": "bad"}):
            with self.subTest(change=change):
                self.assertEqual(self.request("POST", "stories", {**payload, **change})[0], 400)
        for key in ("requestId", "expectedAccountId", "world"):
            self.assertEqual(self.request("POST", "stories", {
                k: v for k, v in payload.items() if k != key
            })[0], 400)

    def test_pre_3a_journal_schema_keeps_initial_replay(self):
        initial = {**self.metadata, "prompt": "", "requestId": str(uuid.uuid4())}
        status, first = self.request("POST", "stories", initial)
        self.assertEqual(status, 201)
        with server.connect() as db:
            db.execute("ALTER TABLE account_creation_requests DROP COLUMN kind")
        server.initialize()
        status, replay = self.request("POST", "stories", initial, session="second")
        self.assertEqual(status, 200)
        self.assertEqual(replay["id"], first["id"])
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT kind FROM account_creation_requests").fetchone()[0], "initial")
