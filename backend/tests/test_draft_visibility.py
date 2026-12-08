"""Unpublished stories are private even to other admitted accounts."""
import uuid

import server
from test_account_ownership import BackendCase


class DraftVisibility(BackendCase):
    def create_draft(self, **overrides):
        return self.create(creationMode="metadata", requestId=str(uuid.uuid4()),
                           expectedAccountId=self.a, **overrides)

    def test_private_story_and_generation_state_are_owner_only(self):
        created = self.create_draft(world="PRIVATE_WORLD", characters=[
            {"name": "PRIVATE_NAME", "description": "PRIVATE_DESCRIPTION"}])
        path = f"stories/{created['id']}"
        for session in ("own", "second"):
            self.assertEqual(self.request("GET", path, session=session), (200, created))
            self.assertEqual(self.request("GET", path + "/generation", session=session)[0], 200)
        for session in ("foreign", None, "expired"):
            for suffix in ("", "/generation"):
                status, result = self.request("GET", path + suffix, session=session)
                self.assertEqual(status, 404)
                self.assertNotIn("PRIVATE_", str(result))

    def test_common_catalog_contains_only_explicitly_public_stories_for_everyone(self):
        published = self.create_draft(title="Public example")
        self.publish(published["id"])
        private = self.create_draft(title="PRIVATE_TITLE", tags=["PRIVATE_TAG"])
        for session in ("own", "second", "foreign", None):
            for path in ("stories", "stories/summaries"):
                status, rows = self.request("GET", path, session=session)
                self.assertEqual(status, 200)
                self.assertEqual([row["id"] for row in rows], [published["id"]])
                self.assertNotIn("PRIVATE_", str(rows))
            self.assertEqual(self.request("GET", f"stories/{published['id']}", session=session)[0], 200)
        self.assertNotEqual(published["id"], private["id"])

    def test_my_stories_contains_only_owned_stories_and_server_publication_status(self):
        published = self.create_draft()
        self.publish(published["id"])
        draft = self.create_draft()
        for session in ("own", "second"):
            status, rows = self.request("GET", "account/stories/summaries", session=session)
            self.assertEqual(status, 200)
            self.assertEqual([(row["id"], row["publicationStatus"]) for row in rows],
                             [(draft["id"], "draft"), (published["id"], "published")])
        for path in ("account/stories", "account/stories/summaries"):
            self.assertEqual(self.request("GET", path, session="foreign"), (200, []))
            self.assertEqual(self.request("GET", path, session=None)[0], 401)

    def test_preexisting_unpublished_story_is_not_shared_or_assigned_by_initialization(self):
        created = self.create(title="Previously created")
        with server.connect() as db:
            db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('Legacy','ru','','PRIVATE_LEGACY','[]','[]',0)")
            legacy = db.execute("SELECT max(id) FROM stories").fetchone()[0]
            before = [tuple(row) for row in db.execute("SELECT * FROM stories ORDER BY id")]
        server.initialize()
        with server.connect() as db:
            self.assertEqual(before, [tuple(row) for row in db.execute("SELECT * FROM stories ORDER BY id")])
            self.assertIsNone(db.execute("SELECT * FROM story_account_owners WHERE story_id=?", (legacy,)).fetchone())
        self.assertEqual(self.request("GET", f"stories/{created['id']}", session="second")[0], 200)
        self.assertEqual(self.request("GET", f"stories/{created['id']}", session="foreign")[0], 404)
        for session in ("own", "foreign", None):
            self.assertEqual(self.request("GET", f"stories/{legacy}", session=session)[0], 404)

    def test_client_cannot_publish_or_claim_a_private_story(self):
        created = self.create_draft()
        payload = {**self.metadata, "creationMode": "metadata", "expectedAccountId": self.a,
                   "requestId": str(uuid.uuid4()), "publicationStatus": "published"}
        self.assertEqual(self.request("POST", "stories", payload)[0], 400)
        self.assertEqual(self.request("PUT", f"stories/{created['id']}", self.metadata,
                                     session="foreign", revision=0)[0], 403)
        self.assertEqual(self.request("GET", "account/stories/summaries", session="foreign"), (200, []))
