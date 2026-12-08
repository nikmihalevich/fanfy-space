"""Public HTTP security regressions using real sessions and a disposable DB."""
import http.client
import json
import os
import tempfile
import threading
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

import credit_ledger
import generation
import oidc
import server
from security_limits import DEFAULT_POLICY
from test_server_helpers import access_policy


class PublicApiSecurity(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.policy = Path(self.tmp.name) / 'policy.json'
        self.policy.write_text(json.dumps(DEFAULT_POLICY))
        for p in (patch.object(server, 'DB', Path(self.tmp.name) / 'test.sqlite'),
                  patch.object(server, 'ORIGIN', 'http://test'),
                  patch.dict(os.environ, {'FANFY_GENERATION': 'fixture',
                                          'FANFY_SECURITY_POLICY': str(self.policy),
                                          'FANFY_ACCESS_POLICY': access_policy(self.tmp.name, [1, 2], range(1, 1001))})):
            p.start()
            self.addCleanup(p.stop)
        server.initialize()
        with server.connect() as db:
            self.account = credit_ledger.get_or_create(db, 'public-test-owner')
            self.session = oidc.create_session(db, 'public-test-owner')
        self.http = server.BoundedHTTPServer(('127.0.0.1', 0), server.Handler)
        self.thread = threading.Thread(target=self.http.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.stop)

    def stop(self):
        self.http.shutdown()
        self.http.server_close()
        self.thread.join()

    def request(self, method, path, data=None, sessions=(), owner='a' * 64, revision=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.http.server_port, timeout=5)
        raw = json.dumps(data).encode() if data is not None else b''
        conn.putrequest(method, '/fanfy/api/' + path)
        conn.putheader('Origin', 'http://test')
        conn.putheader('Content-Type', 'application/json')
        conn.putheader('Content-Length', str(len(raw)))
        if owner is not None:
            conn.putheader('X-Fanfy-Client', owner)
        for token in sessions:
            conn.putheader('X-Fanfy-Session', token)
        if revision is not None:
            conn.putheader('If-Match', str(revision))
        conn.endheaders(raw)
        response = conn.getresponse()
        payload = response.read()
        conn.close()
        return response.status, json.loads(payload) if payload else None

    def test_metadata_only_creation_requires_google_account_session(self):
        status, _ = self.request('POST', 'stories', {'title': 'Anonymous metadata'})
        self.assertEqual(status, 401)
        with server.connect() as db:
            for table in ('stories', 'story_owners', 'account_stories', 'story_creation_requests',
                          'generation_jobs', 'credit_reservations', 'admission_events'):
                self.assertEqual(db.execute('SELECT count(*) FROM ' + table).fetchone()[0], 0, table)


    def generated_story(self):
        data = {'title': 'Shared story', 'prompt': 'PRIVATE_AUTHOR_INSTRUCTION',
                'requestId': str(uuid.uuid4())}
        status, created = self.request('POST', 'stories', data, (self.session,))
        self.assertEqual(status, 201)
        self.assertEqual(created['generation']['status'], 202)
        with server.connect() as db:
            job = generation.claim(db, 'fixture')
            snapshot = json.loads(job['snapshot'])
            self.assertEqual(snapshot['prompt'], data['prompt'])
            generation.finish(db, job, 'Public chapter body', title='Public chapter title')
        return created['id'], data

    def assert_public_story(self, value, envelope=False):
        self.assertNotIn('PRIVATE_AUTHOR_INSTRUCTION', json.dumps(value))
        self.assertEqual(set(value), {'id', 'title', 'language', 'fandom', 'world',
                                     'characters', 'tags', 'favorite', 'revision', 'chapters'} |
                         ({'generation'} if envelope else set()))
        self.assertEqual(len(value['chapters']), 1)
        self.assertEqual(set(value['chapters'][0]), {'id', 'title', 'body', 'revision'})
        self.assertEqual(value['chapters'][0]['title'], 'Public chapter title')
        self.assertEqual(value['chapters'][0]['body'], 'Public chapter body')

    def test_chapter_prompts_are_redacted_from_all_ordinary_story_responses(self):
        sid, creation = self.generated_story()
        with server.connect() as db:
            before = list(db.execute('SELECT id,title,body,prompt,revision FROM chapters'))
        cases = [
            ('shared catalog', 'GET', 'stories', None, (), None, None),
            ('anonymous direct read', 'GET', f'stories/{sid}', None, (), None, None),
            ('foreign capability read', 'GET', f'stories/{sid}', None, (), 'b' * 64, None),
            ('owner read', 'GET', f'stories/{sid}', None, (self.session,), 'a' * 64, None),
            ('account story list', 'GET', 'account/stories', None, (self.session,), 'a' * 64, None),
            ('initial creation replay', 'POST', 'stories', creation, (self.session,), 'a' * 64, None),
            ('metadata mutation', 'PUT', f'stories/{sid}',
             {'title': 'Updated', 'language': '', 'fandom': '', 'world': '',
              'characters': [], 'tags': [], 'favorite': False}, (self.session,), 'a' * 64, 1),
        ]
        for name, method, path, data, sessions, owner, revision in cases:
            with self.subTest(surface=name):
                status, value = self.request(method, path, data, sessions, owner, revision)
                self.assertEqual(status, 200)
                self.assert_public_story(value[0] if isinstance(value, list) else value,
                                         envelope=name == 'initial creation replay')
        with server.connect() as db:
            self.assertEqual([tuple(r) for r in before],
                             [tuple(r) for r in db.execute('SELECT id,title,body,prompt,revision FROM chapters')])
            self.assertEqual(db.execute('SELECT prompt FROM chapters').fetchone()[0], creation['prompt'])


    def test_creation_rejects_expired_revoked_unknown_and_duplicate_sessions(self):
        with server.connect() as db:
            expired = oidc.create_session(db, 'public-test-owner')
            revoked = oidc.create_session(db, 'public-test-owner')
            # Deliberately corrupt fixture: normal session creation now rejects orphans.
            orphan = 'orphan-session-fixture'
            db.execute('INSERT INTO oidc_sessions VALUES(?,?,unixepoch()+60)',
                       (oidc.digest(orphan), 'subject-without-credit-account'))
            db.execute('UPDATE oidc_sessions SET expires=0 WHERE token_hash=?', (oidc.digest(expired),))
            oidc.logout(db, revoked)
        cases = [(), ('unknown',), (expired,), (revoked,), (orphan,),
                 (self.session, self.session), (self.session, 'unknown'), ('unknown', self.session)]
        for initial in (False, True):
            for sessions in cases:
                with self.subTest(initial=initial, session_case=cases.index(sessions)):
                    data = {'title': 'Rejected'}
                    if initial:
                        data.update(prompt='PRIVATE_AUTHOR_INSTRUCTION', requestId=str(uuid.uuid4()))
                    self.assertEqual(self.request('POST', 'stories', data, sessions)[0], 401)
        with server.connect() as db:
            for table in ('stories', 'story_owners', 'account_stories', 'story_creation_requests',
                          'generation_jobs', 'credit_reservations', 'admission_events'):
                self.assertEqual(db.execute('SELECT count(*) FROM ' + table).fetchone()[0], 0, table)
            self.assertEqual(credit_ledger.balance(db, self.account), 10)

    def test_authenticated_metadata_creation_binds_only_its_account_without_generating(self):
        status, created = self.request('POST', 'stories', {'title': 'Metadata only'}, (self.session,))
        self.assertEqual(status, 201)
        self.assertEqual(created['chapters'], [])
        self.assertNotIn('generation', created)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT account_id FROM account_stories WHERE story_id=?',
                                        (created['id'],)).fetchone()[0], self.account)
            self.assertEqual(db.execute('SELECT count(*) FROM generation_jobs').fetchone()[0], 0)
            self.assertEqual(db.execute('SELECT count(*) FROM credit_reservations').fetchone()[0], 0)
            self.assertEqual(credit_ledger.balance(db, self.account), 10)
            credit_ledger.get_or_create(db, 'foreign-account')
            other_session = oidc.create_session(db, 'foreign-account')
        self.assertEqual(self.request('GET', 'account/stories', sessions=(self.session,))[1], [created])
        self.assertEqual(self.request('GET', 'account/stories', sessions=(other_session,))[1], [])
        self.assertEqual(self.request('GET', 'account/stories')[0], 401)
        self.assertEqual(self.request('GET', 'account/stories', sessions=(self.session, self.session))[0], 401)

    def test_legacy_owner_actions_require_google_and_retain_capability_checks(self):
        with server.connect() as db:
            sid = db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) "
                             "VALUES('Legacy','','','','[]','[]',0)").lastrowid
            db.execute('INSERT INTO story_owners VALUES(?,?)',
                       (sid, server.hashlib.sha256(('a' * 64).encode()).hexdigest()))
        path = f'stories/{sid}'
        metadata = {'title': 'Edited legacy', 'language': '', 'fandom': '', 'world': '',
                    'characters': [], 'tags': [], 'favorite': True}
        self.assertEqual(self.request('PUT', path, metadata, (self.session,), 'b' * 64, 0)[0], 403)
        self.assertEqual(self.request('PUT', path, metadata, revision=0)[0], 401)
        status, edited = self.request('PUT', path, metadata, (self.session,), revision=0)
        self.assertEqual(status, 200)
        self.assertEqual(edited['revision'], 1)
        self.assertEqual(self.request('PUT', path, metadata, (self.session,), revision=0)[0], 409)
        self.assertEqual(self.request('POST', path + '/chapters', {'title': 'Manual'}, (self.session,))[0], 403)
        self.assertEqual(self.request('POST', path + '/transfer', {})[0], 401)
        status, transfer = self.request('POST', path + '/transfer', {}, (self.session,))
        self.assertEqual(status, 201)
        self.assertEqual(self.request('POST', 'transfer/redeem', {'token': transfer['token']}, (self.session,), owner='b' * 64)[0], 200)
        self.assertEqual(self.request('DELETE', path, sessions=(self.session,), revision=1)[0], 403)
        self.assertEqual(self.request('DELETE', path, sessions=(self.session,), owner='b' * 64, revision=1)[0], 204)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM account_stories').fetchone()[0], 0)

    def test_initial_request_recovery_remains_owner_only_without_chapter_prompt_exposure(self):
        for state in ('offline', 'failed', 'uncertain'):
            with self.subTest(state=state):
                creation = {'title': 'Recoverable', 'prompt': 'PRIVATE_AUTHOR_INSTRUCTION',
                            'requestId': str(uuid.uuid4())}
                with patch.dict(os.environ, {'FANFY_GENERATION': 'off' if state == 'offline' else 'fixture'}):
                    status, created = self.request('POST', 'stories', creation, (self.session,))
                    self.assertEqual(status, 201)
                    self.assertNotIn(creation['prompt'], json.dumps(created))
                    sid = created['id']
                    if state != 'offline':
                        with server.connect() as db:
                            job = generation.claim(db, 'fixture')
                            generation.fail(db, job['id'], state)
                    status, recovery = self.request('GET', f'stories/{sid}/generation', sessions=(self.session,))
                    self.assertEqual(status, 200)
                    self.assertTrue(recovery['owner'])
                    self.assertEqual(recovery['initialRequest'], {'requestId': creation['requestId'],
                                                                  'prompt': creation['prompt']})
                    for owner, sessions in ((None, ()), ('b' * 64, (self.session,))):
                        _, stranger = self.request('GET', f'stories/{sid}/generation',
                                                   sessions=sessions, owner=owner)
                        self.assertFalse(stranger['owner'])
                        self.assertNotIn('initialRequest', stranger)
                        self.assertNotIn(creation['prompt'], json.dumps(stranger))
                    for path in ('stories', f'stories/{sid}', 'account/stories'):
                        _, public = self.request('GET', path, sessions=(self.session,))
                        self.assertNotIn(creation['prompt'], json.dumps(public))

    def test_generation_snapshots_and_persisted_candidate_prompts_survive_public_redaction(self):
        sid, creation = self.generated_story()
        prompt = 'PRIVATE_REGENERATION_INSTRUCTION'
        data = {'kind': 'regenerate', 'prompt': prompt, 'requestId': str(uuid.uuid4())}
        status, queued = self.request('POST', f'stories/{sid}/generate', data, (self.session,))
        self.assertEqual(status, 202)
        self.assertNotIn(prompt, json.dumps(queued))
        with server.connect() as db:
            before = tuple(db.execute('SELECT prompt,snapshot,request_payload FROM generation_jobs WHERE id=?',
                                      (queued['id'],)).fetchone())
            snapshot = json.loads(before[1])
            self.assertEqual(before[0], prompt)
            self.assertEqual(snapshot['prompt'], prompt)
            self.assertEqual(snapshot['currentChapter']['body'], 'Public chapter body')
            self.assertEqual(json.loads(before[2]), data)
            self.assertEqual(db.execute('SELECT prompt FROM chapters WHERE story_id=?', (sid,)).fetchone()[0], creation['prompt'])
        for path in ('stories', f'stories/{sid}', 'account/stories', f'stories/{sid}/generation'):
            _, public = self.request('GET', path, sessions=(self.session,))
            self.assertNotIn(prompt, json.dumps(public))
            self.assertNotIn(creation['prompt'], json.dumps(public))
        with server.connect() as db:
            self.assertEqual(tuple(db.execute('SELECT prompt,snapshot,request_payload FROM generation_jobs WHERE id=?',
                                              (queued['id'],)).fetchone()), before)
            generation.finish(db, generation.claim(db, 'fixture'), 'Candidate prose', title='Candidate title')
        for owner in ('a' * 64, 'b' * 64):
            status, state = self.request('GET', f'stories/{sid}/generation', sessions=(self.session,), owner=owner)
            self.assertEqual(status, 200)
            self.assertNotIn(prompt, json.dumps(state))
            if owner == 'a' * 64:
                self.assertEqual(set(state['candidate']), {'id', 'title', 'body'})
            else:
                self.assertNotIn('candidate', state)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT prompt FROM generation_candidates WHERE story_id=?', (sid,)).fetchone()[0], prompt)
        decision = {'candidateId': queued['id'], 'decision': 'accept'}
        self.assertEqual(self.request('POST', f'stories/{sid}/decision', decision, (self.session,), 'b' * 64)[0], 403)
        status, accepted = self.request('POST', f'stories/{sid}/decision', decision, (self.session,))
        self.assertEqual(status, 200)
        self.assertNotIn(prompt, json.dumps(accepted))
        _, read = self.request('GET', f'stories/{sid}')
        self.assertEqual(set(read['chapters'][0]), {'id', 'title', 'body', 'revision'})
        self.assertEqual(read['chapters'][0]['body'], 'Candidate prose')
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT prompt FROM chapters WHERE story_id=?', (sid,)).fetchone()[0], prompt)

    def test_public_story_allowlist_excludes_future_private_columns(self):
        sid, _ = self.generated_story()
        with server.connect() as db:
            db.execute("ALTER TABLE stories ADD COLUMN internal_instruction TEXT NOT NULL DEFAULT 'PRIVATE_FUTURE_STORY_FIELD'")
            db.execute("ALTER TABLE chapters ADD COLUMN internal_instruction TEXT NOT NULL DEFAULT 'PRIVATE_FUTURE_CHAPTER_FIELD'")
        status, read = self.request('GET', f'stories/{sid}')
        self.assertEqual(status, 200)
        self.assert_public_story(read)
        self.assertNotIn('PRIVATE_FUTURE', json.dumps(read))


    def test_metadata_only_creation_limit_counts_one_new_card(self):
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, account_creations_per_utc_day=1)))
        statuses = [self.request('POST', 'stories', {'title': 'Limited'}, (self.session,))[0]
                    for _ in range(2)]
        self.assertEqual(statuses, [201, 429])
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM stories').fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT count(*) FROM admission_events WHERE kind='creation'").fetchone()[0], 1)
            self.assertEqual(db.execute('SELECT count(*) FROM account_stories').fetchone()[0], 1)

    def test_initial_creation_replay_bypasses_creation_cap_and_records_once(self):
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, account_creations_per_utc_day=1)))
        creation = {'title': 'Initial limited', 'prompt': 'PRIVATE_AUTHOR_INSTRUCTION',
                    'requestId': str(uuid.uuid4())}
        status, created = self.request('POST', 'stories', creation, (self.session,))
        self.assertEqual(status, 201)
        self.assertEqual(created['generation']['status'], 202)
        status, replay = self.request('POST', 'stories', creation, (self.session,))
        self.assertEqual(status, 200)
        self.assertEqual(replay['id'], created['id'])
        self.assertEqual(replay['generation']['status'], 200)
        # Creation admission is irrelevant to a persisted idempotency lookup,
        # even when the policy cannot currently be read.
        self.policy.write_text('{invalid')
        self.assertEqual(self.request('POST', 'stories', creation, (self.session,))[0], 200)
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, account_creations_per_utc_day=1)))
        different = dict(creation, requestId=str(uuid.uuid4()))
        self.assertEqual(self.request('POST', 'stories', different, (self.session,))[0], 429)
        self.assertEqual(self.request('POST', 'stories', {'title': 'Metadata limited'}, (self.session,))[0], 429)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM stories').fetchone()[0], 1)
            self.assertEqual(db.execute('SELECT count(*) FROM generation_jobs').fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT count(*) FROM admission_events WHERE kind='creation'").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT count(*) FROM admission_events WHERE kind='generation'").fetchone()[0], 1)

    def test_offline_initial_card_counts_once_and_owner_recovery_survives_cap(self):
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, account_creations_per_utc_day=1)))
        creation = {'title': 'Offline limited', 'prompt': 'PRIVATE_AUTHOR_INSTRUCTION',
                    'requestId': str(uuid.uuid4())}
        with patch.dict(os.environ, {'FANFY_GENERATION': 'off'}):
            status, created = self.request('POST', 'stories', creation, (self.session,))
            self.assertEqual(status, 201)
            self.assertEqual(created['generation']['status'], 503)
            self.assertEqual(self.request('POST', 'stories', creation, (self.session,))[0], 200)
            self.assertEqual(self.request('POST', 'stories', {'title': 'Over limit'}, (self.session,))[0], 429)
            status, recovery = self.request('GET', f"stories/{created['id']}/generation", sessions=(self.session,))
            self.assertEqual(status, 200)
            self.assertEqual(recovery['initialRequest'], {'requestId': creation['requestId'], 'prompt': creation['prompt']})
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM admission_events WHERE kind='creation'").fetchone()[0], 1)
            self.assertEqual(db.execute('SELECT count(*) FROM generation_jobs').fetchone()[0], 0)

    def test_malformed_policy_rejects_new_cards_without_persistence(self):
        self.policy.write_text('{invalid')
        for data in ({'title': 'Metadata'}, {'title': 'Initial', 'prompt': '', 'requestId': str(uuid.uuid4())}):
            with self.subTest(initial='prompt' in data):
                self.assertEqual(self.request('POST', 'stories', data, (self.session,))[0], 503)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM stories').fetchone()[0], 0)
            self.assertEqual(db.execute('SELECT count(*) FROM admission_events').fetchone()[0], 0)

    def test_paused_model_still_allows_metadata_creation_within_cap(self):
        self.policy.write_text(json.dumps(dict(DEFAULT_POLICY, enabled=False, account_creations_per_utc_day=1)))
        self.assertEqual(self.request('POST', 'stories', {'title': 'Allowed metadata'}, (self.session,))[0], 201)
        self.assertEqual(self.request('POST', 'stories', {'title': 'Over cap'}, (self.session,))[0], 429)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM stories').fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT count(*) FROM admission_events WHERE kind='creation'").fetchone()[0], 1)


if __name__ == '__main__':
    unittest.main()
