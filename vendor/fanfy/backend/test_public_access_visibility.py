"""Public-access boundaries over HTTP; disposable DB, no provider calls."""
import hashlib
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


class PublicAccessVisibility(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        self.access = root / 'access.json'
        self.access.write_text(json.dumps({'version': 1, 'allowed_account_ids': [1, 2],
                                           'public_story_ids': []}))
        self.access.chmod(0o644)
        security = root / 'security.json'
        security.write_text(json.dumps(DEFAULT_POLICY))
        for p in (patch.object(server, 'DB', root / 'test.sqlite3'),
                  patch.object(server, 'ORIGIN', 'http://test'),
                  patch.dict(os.environ, {'FANFY_GENERATION': 'fixture',
                                          'FANFY_ACCESS_POLICY': str(self.access),
                                          'FANFY_SECURITY_POLICY': str(security)}),
                  patch.object(oidc, 'fetch_json', side_effect=AssertionError('No provider network'))):
            p.start()
            self.addCleanup(p.stop)
        server.initialize()
        self.sessions = []
        # Mint the third session while allowed, then revoke its account in policy.
        self.policy(allowed=(1, 2, 3))
        with server.connect() as db:
            for i in range(1, 4):
                self.assertEqual(credit_ledger.get_or_create(db, f'visibility-google-{i}'), i)
                self.sessions.append(oidc.create_session(db, f'visibility-google-{i}'))
            self.sid = db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) "
                                  "VALUES('PRIVATE_TITLE','en','PRIVATE_FANDOM','PRIVATE_WORLD','[]','[]',0)").lastrowid
            self.cid = db.execute('INSERT INTO chapters(story_id,title,body,prompt) VALUES(?,?,?,?)',
                                  (self.sid, 'PRIVATE_CHAPTER_TITLE', 'PRIVATE_BODY', 'PRIVATE_AUTHOR_PROMPT')).lastrowid
            db.execute('INSERT INTO story_owners VALUES(?,?)', (self.sid, self.owner_hash()))
            db.execute('INSERT INTO account_stories VALUES(?,?)', (self.sid, 1))
        self.policy()
        self.http = server.BoundedHTTPServer(('127.0.0.1', 0), server.Handler)
        self.thread = threading.Thread(target=self.http.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.stop)

    def stop(self):
        self.http.shutdown()
        self.http.server_close()
        self.thread.join()

    def owner_hash(self):
        return hashlib.sha256(('a' * 64).encode()).hexdigest()

    def policy(self, allowed=(1, 2), published=()):
        self.access.write_text(json.dumps({'version': 1, 'allowed_account_ids': list(allowed),
                                           'public_story_ids': list(published)}))

    def request(self, method, path, data=None, sessions=(), owner=None, revision=None):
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

    def assert_hidden(self, path, sessions=(), owner=None):
        status, value = self.request('GET', path, sessions=sessions, owner=owner)
        self.assertEqual((status, value), (404, {'error': 'Not found'}))

    def test_anonymous_catalog_empty_and_private_paths_generic_404(self):
        for owner in (None, 'a' * 64, 'b' * 64):
            with self.subTest(owner=owner):
                self.assertEqual(self.request('GET', 'stories?public=1&account=1', owner=owner), (200, []))
        for path in (f'stories/{self.sid}', f'stories/000{self.sid}?owner=true',
                     f'stories/{self.sid}/generation?accountId=1',
                     f'stories/{self.sid}/chapters/{self.cid}',
                     f'stories/{self.sid}/chapters', f'stories/%31',
                     f'stories/{self.sid}/', f'stories/{self.sid}/generation/'):
            with self.subTest(path=path):
                self.assert_hidden(path, owner='a' * 64)
    def snapshot(self):
        with server.connect() as db:
            return '\n'.join(db.iterdump())

    def test_known_capability_without_login_cannot_mutate_any_story_surface(self):
        token = 'c' * 64
        with server.connect() as db:
            db.execute('INSERT INTO story_transfers VALUES(?,?,?,?)',
                       (self.sid, self.owner_hash(), hashlib.sha256(token.encode()).hexdigest(), 9999999999))
        before = self.snapshot()
        metadata = {'title': 'CHANGED', 'language': 'en', 'fandom': '', 'world': '',
                    'characters': [], 'tags': [], 'favorite': False}
        requests = [
            ('POST', 'stories', {'title': 'NEW'}, None),
            ('POST', 'stories', {'title': 'NEW', 'prompt': 'NEW_PROMPT', 'requestId': str(uuid.uuid4())}, None),
            ('PUT', f'stories/{self.sid}', metadata, 0),
            ('DELETE', f'stories/{self.sid}', None, 0),
            ('POST', f'stories/{self.sid}/transfer', {}, None),
            ('POST', 'transfer/redeem', {'token': token}, None),
            ('POST', f'stories/{self.sid}/decision', {'candidateId': 99, 'decision': 'reject'}, None),
            ('POST', f'stories/{self.sid}/decision', {'uncertainJobId': 99, 'acknowledge': True}, None),
            ('POST', f'stories/{self.sid}/generate', {'kind': 'next', 'prompt': '', 'requestId': str(uuid.uuid4())}, None),
            ('POST', f'stories/{self.sid}/chapters', {'title': 'Manual'}, None),
            ('PUT', f'stories/{self.sid}/chapters/{self.cid}', {}, 0),
            ('DELETE', f'stories/{self.sid}/chapters/{self.cid}', None, 0),
        ]
        for method, path, data, revision in requests:
            with self.subTest(method=method, path=path):
                status, result = self.request(method, path, data, owner='a' * 64, revision=revision)
                self.assertIn(status, (401, 403))
                self.assertNotIn('PRIVATE_', json.dumps(result))
        self.assertEqual(self.snapshot(), before)
    def candidate(self):
        with server.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            status, queued = generation.enqueue(db, self.sid,
                {'kind': 'regenerate', 'prompt': 'PRIVATE_REGEN_PROMPT', 'requestId': str(uuid.uuid4())},
                self.owner_hash(), 1)
            self.assertEqual(status, 202)
            db.commit()
            generation.finish(db, generation.claim(db, 'fixture'), 'PRIVATE_CANDIDATE_BODY', title='PRIVATE_CANDIDATE_TITLE')
        return queued

    def test_published_id_anonymous_read_never_grants_owner_or_job_fields(self):
        self.candidate()
        self.policy(published=(self.sid,))
        for path in ('stories', f'stories/{self.sid}', f'stories/000{self.sid}?published=false'):
            with self.subTest(path=path):
                status, value = self.request('GET', path, owner='a' * 64)
                self.assertEqual(status, 200)
                self.assertIn('PRIVATE_BODY', json.dumps(value))
                self.assertNotIn('PROMPT', json.dumps(value))
        status, value = self.request('GET', f'stories/{self.sid}/generation', owner='a' * 64)
        self.assertEqual(status, 200)
        self.assertFalse(value['owner'])
        self.assertFalse(value['available'])
        self.assertIsNone(value['job'])
        self.assertIsNone(value.get('uncertain'))
        self.assertNotIn('candidate', value)
        self.assertNotIn('initialRequest', value)
        self.assertNotIn('PRIVATE_', json.dumps(value))
        before = self.snapshot()
        self.assertEqual(self.request('POST', f'stories/{self.sid}/transfer', {}, owner='a' * 64)[0], 401)
        self.assertEqual(self.snapshot(), before)
        self.policy()
        self.assertEqual(self.request('GET', 'stories'), (200, []))
        self.assert_hidden(f'stories/{self.sid}')
    def test_disallowed_revoked_expired_unknown_and_ambiguous_sessions_fail_closed(self):
        with server.connect() as db:
            expired = oidc.create_session(db, 'visibility-google-1')
            revoked = oidc.create_session(db, 'visibility-google-1')
            db.execute('UPDATE oidc_sessions SET expires=0 WHERE token_hash=?', (oidc.digest(expired),))
            oidc.logout(db, revoked)
        self.policy(allowed=(2,))
        before = self.snapshot()
        invalid_sessions = ((self.sessions[0],), (self.sessions[2],), (expired,), (revoked,),
                            ('unknown',), (self.sessions[1], self.sessions[1]))
        for index, sessions in enumerate(invalid_sessions):
            with self.subTest(sessions_index=index):
                self.assertEqual(self.request('GET', 'stories', sessions=sessions, owner='a' * 64), (200, []))
                self.assert_hidden(f'stories/{self.sid}', sessions=sessions, owner='a' * 64)
                self.assert_hidden(f'stories/{self.sid}/generation', sessions=sessions, owner='a' * 64)
                for path in ('account', 'account/stories', 'account/history'):
                    self.assertEqual(self.request('GET', path, sessions=sessions)[0], 401)
                for method, path, data, revision in (
                    ('POST', 'stories', {'title': 'DENIED'}, None),
                    ('POST', f'stories/{self.sid}/transfer', {}, None),
                    ('DELETE', f'stories/{self.sid}', None, 0)):
                    self.assertEqual(self.request(method, path, data, sessions, 'a' * 64, revision)[0], 401)
        self.assertEqual(self.snapshot(), before)
        # Revocation is fresh, not a cached property of an already valid cookie.
        self.assertEqual(self.request('GET', f'stories/{self.sid}', sessions=(self.sessions[1],))[0], 200)
        self.policy(allowed=())
        self.assert_hidden(f'stories/{self.sid}', sessions=(self.sessions[1],))
    def test_oversized_numeric_private_path_variant_is_generic_404(self):
        self.assert_hidden('stories/' + '0' * 5000 + str(self.sid), owner='a' * 64)

    def assert_reader_dto(self, value):
        self.assertEqual(set(value), {'id', 'title', 'language', 'fandom', 'world',
                                     'characters', 'tags', 'favorite', 'revision', 'chapters'})
        for chapter in value['chapters']:
            self.assertEqual(set(chapter), {'id', 'title', 'body', 'revision'})
        self.assertNotIn('PROMPT', json.dumps(value))

    def test_both_allowed_accounts_read_closed_shared_catalog_without_owner_fields(self):
        self.candidate()
        before = self.snapshot()
        for session in self.sessions[:2]:
            for owner in (None, 'b' * 64):
                for path in ('stories', f'stories/{self.sid}?accountId=3'):
                    with self.subTest(account=self.sessions.index(session), owner=owner, path=path):
                        status, value = self.request('GET', path, sessions=(session,), owner=owner)
                        self.assertEqual(status, 200)
                        dto = value[0] if isinstance(value, list) else value
                        self.assertEqual(dto['id'], self.sid)
                        self.assertEqual(dto['chapters'][0]['body'], 'PRIVATE_BODY')
                        self.assert_reader_dto(dto)
                status, state = self.request('GET', f'stories/{self.sid}/generation',
                                             sessions=(session,), owner=owner)
                self.assertEqual(status, 200)
                self.assertFalse(state['owner'])
                self.assertNotIn('candidate', state)
                self.assertNotIn('initialRequest', state)
                self.assertNotIn('PRIVATE_CANDIDATE', json.dumps(state))
                self.assertNotIn('PROMPT', json.dumps(state))
        for index, expected in ((0, 1), (1, 0)):
            status, values = self.request('GET', 'account/stories', sessions=(self.sessions[index],))
            self.assertEqual(status, 200)
            self.assertEqual(len(values), expected)
            for value in values:
                self.assert_reader_dto(value)
        status, owner_state = self.request('GET', f'stories/{self.sid}/generation',
                                          sessions=(self.sessions[0],), owner='a' * 64)
        self.assertEqual(status, 200)
        self.assertTrue(owner_state['owner'])
        self.assertEqual(set(owner_state['candidate']), {'id', 'title', 'body'})
        self.assertNotIn('PROMPT', json.dumps(owner_state))
        self.assertEqual(self.snapshot(), before)

    def test_ordinary_mutation_dtos_omit_prompts_and_keep_capability_ownership(self):
        before = self.snapshot()
        metadata = {'title': 'Updated', 'language': 'en', 'fandom': 'Fandom', 'world': 'World',
                    'characters': [], 'tags': [], 'favorite': False}
        self.assertEqual(self.request('PUT', f'stories/{self.sid}', metadata,
                                     (self.sessions[1],), 'b' * 64, 0)[0], 403)
        self.assertEqual(self.snapshot(), before)
        status, value = self.request('PUT', f'stories/{self.sid}', metadata,
                                     (self.sessions[0],), 'a' * 64, 0)
        self.assertEqual(status, 200)
        self.assert_reader_dto(value)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT prompt FROM chapters WHERE id=?', (self.cid,)).fetchone()[0],
                             'PRIVATE_AUTHOR_PROMPT')
        creation = {'title': 'New private', 'prompt': 'PRIVATE_INITIAL_PROMPT', 'requestId': str(uuid.uuid4())}
        for expected in (201, 200):
            status, value = self.request('POST', 'stories', creation, (self.sessions[0],), 'a' * 64)
            self.assertEqual(status, expected)
            self.assertNotIn('PROMPT', json.dumps(value))
            self.assert_reader_dto({k: v for k, v in value.items() if k != 'generation'})
        self.assertEqual(self.request('GET', 'stories'), (200, []))

    def test_initial_instruction_recovery_needs_both_allowed_login_and_owner(self):
        creation = {'title': 'Recoverable', 'prompt': 'PRIVATE_INITIAL_PROMPT', 'requestId': str(uuid.uuid4())}
        with patch.dict(os.environ, {'FANFY_GENERATION': 'off'}):
            status, saved = self.request('POST', 'stories', creation, (self.sessions[0],), 'a' * 64)
            self.assertEqual(status, 201)
            path = f"stories/{saved['id']}/generation"
            self.assert_hidden(path, owner='a' * 64)
            status, foreign = self.request('GET', path, sessions=(self.sessions[1],), owner='b' * 64)
            self.assertEqual(status, 200)
            self.assertNotIn('initialRequest', foreign)
            self.assertNotIn('PRIVATE_INITIAL_PROMPT', json.dumps(foreign))
            status, owned = self.request('GET', path, sessions=(self.sessions[0],), owner='a' * 64)
            self.assertEqual(status, 200)
            self.assertEqual(owned['initialRequest'], {'requestId': creation['requestId'], 'prompt': creation['prompt']})
            self.policy(published=(saved['id'],))
            status, public = self.request('GET', path, owner='a' * 64)
            self.assertEqual(status, 200)
            self.assertNotIn('initialRequest', public)
            self.assertNotIn('PRIVATE_INITIAL_PROMPT', json.dumps(public))

    def test_missing_unreadable_malformed_policy_blocks_reads_and_writes_without_changes(self):
        before = self.snapshot()
        invalid = ('{invalid', '{}', '[]',
                   '{"version":1,"allowed_account_ids":[true],"public_story_ids":[]}',
                   '{"version":1,"allowed_account_ids":[1,2],"public_story_ids":"1"}')
        for raw in invalid:
            with self.subTest(policy=raw):
                self.access.write_text(raw)
                self.assert_policy_unavailable()
        self.access.unlink()
        self.assert_policy_unavailable()
        self.access.mkdir()
        self.assert_policy_unavailable()
        self.assertEqual(self.snapshot(), before)

    def assert_policy_unavailable(self):
        for sessions in ((), (self.sessions[0],)):
            for path in ('stories', f'stories/{self.sid}', f'stories/{self.sid}/generation',
                         'account', 'account/stories', 'account/history'):
                status, result = self.request('GET', path, sessions=sessions, owner='a' * 64)
                self.assertEqual((status, result), (503, {'error': 'Access unavailable'}))
            for method, path, data, revision in (
                ('POST', 'stories', {'title': 'DENIED'}, None),
                ('POST', f'stories/{self.sid}/transfer', {}, None),
                ('DELETE', f'stories/{self.sid}', None, 0)):
                status, result = self.request(method, path, data, sessions, 'a' * 64, revision)
                self.assertEqual((status, result), (503, {'error': 'Access unavailable'}))


if __name__ == '__main__':
    unittest.main()
