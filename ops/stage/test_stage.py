import importlib.util
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("stage_bootstrap", Path(__file__).with_name("bootstrap.py"))
stage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stage)
sys.path.insert(0, str(stage.common.SNAPSHOT / "backend"))
sys.path.insert(0, str(stage.ROOT / "backend"))
import server


class StageDatabase(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.data = Path(temporary.name) / "data"
        database = patch.object(server, "DB", self.data / "db" / "fanfy.sqlite3")
        database.start()
        self.addCleanup(database.stop)
        environment = patch.dict("os.environ", {"FANFY_GENERATION": "off"}, clear=True)
        environment.start()
        self.addCleanup(environment.stop)

    def test_stage_data_is_distinct_and_persistent(self):
        self.assertEqual(stage.prepare_database(server, self.data), [1, 2, 3])
        marker = json.loads((self.data / "identity.json").read_text())
        self.assertEqual(marker["kind"], stage.IDENTITY)
        with server.connect() as db:
            db.execute("UPDATE stories SET title='Persistent stage title' WHERE id=1")
        stage.prepare_database(server, self.data)
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT title FROM stories WHERE id=1").fetchone()[0],
                             "Persistent stage title")
        with self.assertRaises(RuntimeError):
            stage.common.prepare_database(server, self.data)

    def test_refuses_local_or_unknown_data(self):
        stage.common.prepare_database(server, self.data)
        with self.assertRaises(RuntimeError):
            stage.prepare_database(server, self.data)

    def test_no_accounts_are_allowed(self):
        self.assertEqual(stage.access_policy([1, 2, 3]),
                         {"version": 1, "allowed_account_ids": [], "public_story_ids": [1, 2, 3]})


if __name__ == "__main__":
    unittest.main()
