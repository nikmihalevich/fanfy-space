import hashlib
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

import bootstrap

sys.path.insert(0, str(bootstrap.SNAPSHOT / "backend"))
sys.path.insert(0, str(bootstrap.ROOT / "backend"))
import server


class LocalDatabase(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.data = Path(self.temporary.name) / "data"
        database = self.data / "db" / "fanfy.sqlite3"
        self.patch = patch.object(server, "DB", database)
        self.patch.start()
        self.addCleanup(self.patch.stop)
        environment = patch.dict("os.environ", {"FANFY_GENERATION": "off"}, clear=True)
        environment.start()
        self.addCleanup(environment.stop)

    def test_seeds_once_and_preserves_changes(self):
        self.assertEqual(bootstrap.prepare_database(server, self.data), [1, 2, 3])
        with server.connect() as db:
            db.execute("UPDATE stories SET title='Persistent local title' WHERE id=1")
        self.assertEqual(bootstrap.prepare_database(server, self.data), [1, 2, 3])
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM stories").fetchone()[0], 4)
            self.assertEqual(
                db.execute("SELECT title FROM stories WHERE id=1").fetchone()[0],
                "Persistent local title",
            )

    def test_refuses_unrecognized_existing_data(self):
        self.data.mkdir()
        (self.data / "foreign.sqlite3").write_text("do not touch", encoding="utf-8")
        with self.assertRaises(RuntimeError):
            bootstrap.prepare_database(server, self.data)
        self.assertEqual((self.data / "foreign.sqlite3").read_text(), "do not touch")
        self.assertFalse((self.data / "db").exists())

    def test_refuses_wrong_identity(self):
        bootstrap.prepare_database(server, self.data)
        (self.data / "identity.json").write_text('{"kind":"foreign"}')
        with self.assertRaises(RuntimeError):
            bootstrap.prepare_database(server, self.data)

    def test_only_explicit_synthetic_accounts_survive_restart(self):
        import credit_ledger
        bootstrap.prepare_database(server, self.data)
        with server.connect() as db:
            local = credit_ledger.get_or_create(db, "synthetic-local-author")
            other = credit_ledger.get_or_create(db, "unrelated-fixture")
        marker = self.data / "identity.json"
        identity = json.loads(marker.read_text())
        marker.write_text(json.dumps({**identity, "local_account_ids": [local]}))
        self.assertEqual(bootstrap.local_account_ids(server, self.data), [local])
        marker.write_text(json.dumps({**identity, "local_account_ids": [other]}))
        with self.assertRaises(RuntimeError):
            bootstrap.local_account_ids(server, self.data)

    def test_detects_snapshot_modification_and_unexpected_file(self):
        root = Path(self.temporary.name) / "snapshot"
        root.mkdir()
        original = b"original"
        source = root / "server.py"
        source.write_bytes(original)
        (root / "manifest.json").write_text(json.dumps({
            "files": {"server.py": hashlib.sha256(original).hexdigest()},
        }))
        bootstrap.verify_snapshot(root)
        source.write_bytes(b"modified")
        with self.assertRaises(RuntimeError):
            bootstrap.verify_snapshot(root)
        source.write_bytes(original)
        (root / "extra.py").write_text("unexpected")
        with self.assertRaises(RuntimeError):
            bootstrap.verify_snapshot(root)


if __name__ == "__main__":
    unittest.main()
