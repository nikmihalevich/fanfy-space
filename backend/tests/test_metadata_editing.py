"""Metadata editing preserves revisions, ownership and unrelated story data."""
import concurrent.futures

import server

from test_account_ownership import BackendCase


class MetadataEditing(BackendCase):
    def test_owner_view_pins_account_and_excludes_chapters(self):
        created = self.create()
        path = f"account/stories/{created['id']}"
        status, view = self.request("GET", path, session="second")
        self.assertEqual(status, 200)
        self.assertEqual(view["accountId"], self.a)
        self.assertEqual(view["story"], {k: v for k, v in created.items() if k != "chapters"})
        self.assertEqual(self.request("GET", path, session=None)[0], 401)
        self.assertEqual(self.request("GET", path, session="foreign")[0], 404)
        self.publish(created["id"])
        self.assertEqual(self.request("GET", path, session="foreign")[0], 404)

    def test_account_pin_constrains_instead_of_granting_rights(self):
        sid = self.create()["id"]
        path = f"stories/{sid}"
        for value in (self.b, True, "1", None):
            payload = {**self.metadata, "expectedAccountId": value}
            status, _ = self.request("PUT", path, payload, revision=0)
            self.assertEqual(status, 409 if value == self.b else 400)
        self.assertEqual(self.request("PUT", path, {
            **self.metadata, "expectedAccountId": self.a,
        }, revision=0, session="foreign")[0], 403)
        self.assertEqual(self.request("GET", path)[1]["revision"], 0)

    def test_edit_all_metadata_keeps_chapters_owner_and_credits(self):
        created = self.create(favorite=True)
        sid = created["id"]
        with server.connect() as db:
            db.execute("INSERT INTO chapters(story_id,title,body,prompt) VALUES(?,?,?,?)",
                       (sid, "Chapter", "Unchanged body", "Private prompt"))
        before = self.request("GET", f"stories/{sid}")[1]
        payload = {
            "title": "Новое название", "language": "en", "fandom": "Фандом",
            "world": "Новый мир\nсо строками",
            "characters": [{"name": "Имя", "description": "Описание"}],
            "tags": ["тег"], "favorite": True, "expectedAccountId": self.a,
        }
        status, edited = self.request("PUT", f"stories/{sid}", payload,
                                      revision=0, session="second")
        self.assertEqual(status, 200)
        self.assertEqual(edited["revision"], 1)
        self.assertEqual(edited["chapters"], before["chapters"])
        for key in self.metadata:
            self.assertEqual(edited[key], payload[key])
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT account_id FROM story_account_owners WHERE story_id=?", (sid,)).fetchone()[0], self.a)
            self.assertEqual(db.execute("SELECT prompt FROM chapters WHERE story_id=?", (sid,)).fetchone()[0], "Private prompt")
            for table in ("generation_jobs", "credit_reservations"):
                self.assertEqual(db.execute(f"SELECT count(*) FROM {table}").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT count(*) FROM credit_entries WHERE reason != 'welcome'").fetchone()[0], 0)

    def test_stale_and_replayed_updates_never_increment_twice(self):
        sid = self.create()["id"]
        path = f"stories/{sid}"
        payload = {**self.metadata, "title": "First", "expectedAccountId": self.a}
        self.assertEqual(self.request("PUT", path, payload, revision=0)[0], 200)
        self.assertEqual(self.request("PUT", path, payload, revision=0)[0], 409)
        self.assertEqual(self.request("PUT", path, {**payload, "title": "Stale"}, revision=0)[0], 409)
        current = self.request("GET", path)[1]
        self.assertEqual((current["revision"], current["title"]), (1, "First"))

    def test_two_sessions_cannot_both_save_the_same_revision(self):
        sid = self.create()["id"]
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda session: self.request("PUT", f"stories/{sid}",
                {**self.metadata, "title": session, "expectedAccountId": self.a},
                revision=0, session=session), ("own", "second")))
        self.assertEqual(sorted(status for status, _ in results), [200, 409])
        self.assertEqual(self.request("GET", f"stories/{sid}")[1]["revision"], 1)
