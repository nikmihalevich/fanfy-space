import json
import os
import sqlite3
import unittest
import uuid
from unittest.mock import patch

import generation as gen
import hermes_worker


class GenerationV2(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:', isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.executescript('''CREATE TABLE stories(id INTEGER PRIMARY KEY, title TEXT, language TEXT, fandom TEXT, world TEXT, characters TEXT, tags TEXT, revision INTEGER DEFAULT 0);
        CREATE TABLE chapters(id INTEGER PRIMARY KEY, story_id INTEGER, title TEXT, body TEXT, prompt TEXT, revision INTEGER DEFAULT 0);
        INSERT INTO stories VALUES(1,'Story','en','','','[]','[]',0);''')
        gen.initialize(self.db)
        self.env = patch.dict(os.environ, {'FANFY_GENERATION':'fixture'})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.addCleanup(self.db.close)

    def enqueue(self, kind='next', prompt='', key=None):
        self.db.execute('BEGIN IMMEDIATE')
        result = gen.enqueue(self.db, 1, {'requestId':key or str(uuid.uuid4()), 'kind':kind, 'prompt':prompt}, 'owner')
        self.db.commit()
        return result

    def test_writer_stores_ai_title_with_automatic_number(self):
        class Fixture:
            def complete(self, snapshot):
                data = json.loads(snapshot)
                assert data['chapterTitle']['number'] == 1
                assert data['story']['language'] == 'en'
                return json.dumps({'title': 'The Green Lighthouse Is Lit', 'body': 'A chapter'})
        self.enqueue()
        hermes_worker.process(self.db, gen.claim(self.db, 'fixture'), Fixture())
        self.assertEqual(tuple(self.db.execute('SELECT title,body FROM chapters').fetchone()),
                         ('Chapter 1 — The Green Lighthouse Is Lit', 'A chapter'))
        self.assertEqual(gen.status(self.db, 1, 'owner')[1]['job']['title'], 'Chapter 1 — The Green Lighthouse Is Lit')

    def test_regeneration_has_own_title_and_reject_restores_previous(self):
        class Fixture:
            def __init__(self): self.n = 0
            def complete(self, snapshot):
                self.n += 1
                return json.dumps({'title': ['Lighthouse', 'New Horizon'][self.n-1], 'body': str(self.n)})
        client = Fixture()
        self.enqueue(); hermes_worker.process(self.db, gen.claim(self.db, 'fixture'), client)
        self.enqueue('regenerate'); hermes_worker.process(self.db, gen.claim(self.db, 'fixture'), client)
        candidate = gen.status(self.db, 1, 'owner')[1]['candidate']
        self.assertEqual(candidate['title'], 'Chapter 1 — New Horizon')
        self.db.execute('BEGIN IMMEDIATE')
        gen.decide(self.db, 1, 'owner', {'candidateId':candidate['id'], 'decision':'reject'})
        self.db.commit()
        self.assertEqual(self.db.execute('SELECT title FROM chapters').fetchone()[0], 'Chapter 1 — Lighthouse')

    def test_next_is_durable_and_request_id_idempotent(self):
        key = str(uuid.uuid4())
        code, job = self.enqueue(key=key)
        self.assertEqual(code, 202)
        self.assertEqual(self.enqueue(key=key)[1]['id'], job['id'])
        running = gen.claim(self.db, 'fixture')
        gen.finish(self.db, running, 'A chapter')
        self.assertEqual(self.db.execute('SELECT body FROM chapters').fetchone()[0], 'A chapter')
        self.assertEqual(gen.status(self.db, 1, 'owner')[1]['job']['state'], 'done')

    def test_regeneration_waits_for_decision_and_preserves_original(self):
        self.enqueue()
        gen.finish(self.db, gen.claim(self.db, 'fixture'), 'Original')
        self.assertEqual(self.enqueue('regenerate')[0], 202)
        gen.finish(self.db, gen.claim(self.db, 'fixture'), 'Alternative')
        candidate = gen.status(self.db, 1, 'owner')[1]['candidate']
        self.assertEqual(candidate['body'], 'Alternative')
        self.assertEqual(self.db.execute('SELECT body FROM chapters').fetchone()[0], 'Original')
        self.assertEqual(self.enqueue()[0], 409)
        self.db.execute('BEGIN IMMEDIATE')
        result = gen.decide(self.db, 1, 'owner', {'candidateId':candidate['id'], 'decision':'accept'})
        self.db.commit()
        self.assertEqual(result[0], 200)
        self.assertEqual(self.db.execute('SELECT body FROM chapters').fetchone()[0], 'Alternative')

    def test_accepting_candidate_increments_chapter_revision(self):
        self.db.execute("INSERT INTO chapters VALUES(1,1,'Old title','Old body','Old prompt',7)")
        self.db.execute("INSERT INTO generation_candidates(id,story_id,target_id,title,body,prompt,owner_hash) VALUES(1,1,1,'New title','New body','New prompt','owner')")
        self.db.execute('BEGIN IMMEDIATE')
        result = gen.decide(self.db, 1, 'owner', {'candidateId':1, 'decision':'accept'})
        self.db.commit()
        self.assertEqual(result[0], 200)
        chapter = self.db.execute('SELECT title,body,prompt,revision FROM chapters WHERE id=1').fetchone()
        self.assertEqual(tuple(chapter), ('New title','New body','New prompt',8))

    def test_quota_counts_success_once_and_failed_jobs_do_not_consume(self):
        for _ in range(30):
            self.assertEqual(self.enqueue()[0], 202)
            job = gen.claim(self.db, 'fixture')
            gen.finish(self.db, job, 'chapter')
            gen.finish(self.db, job, 'chapter')
        self.assertEqual(self.enqueue()[0], 429)

    def test_rejected_regeneration_is_still_charged(self):
        self.enqueue()
        gen.finish(self.db, gen.claim(self.db, 'fixture'), 'Original')
        self.enqueue('regenerate')
        gen.finish(self.db, gen.claim(self.db, 'fixture'), 'Alternative')
        candidate = gen.status(self.db, 1, 'owner')[1]['candidate']
        self.db.execute('BEGIN IMMEDIATE')
        self.assertEqual(gen.decide(self.db, 1, 'owner', {'candidateId':candidate['id'], 'decision':'reject'})[0], 200)
        self.db.commit()
        self.assertEqual(self.db.execute('SELECT count(*) FROM generation_successes').fetchone()[0], 2)
        self.assertEqual(self.db.execute('SELECT body FROM chapters').fetchone()[0], 'Original')

    def test_active_reservation_uses_last_quota_slot(self):
        self.db.executemany("INSERT INTO generation_successes(job_id,owner_hash,day) VALUES(?,'owner',date('now'))", [(1000+i,) for i in range(29)])
        self.assertEqual(self.enqueue()[0], 202)
        self.assertFalse(gen.quota(self.db, 'owner'))
        self.db.execute("UPDATE generation_jobs SET state='failed'")
        self.assertTrue(gen.quota(self.db, 'owner'))

    def test_worker_uses_rolling_summary_and_prechapter_regeneration_context(self):
        class Fixture:
            def __init__(self): self.calls=[]
            def complete(self, snapshot):
                value=json.loads(snapshot); self.calls.append(value)
                if value.get('task')=='summarize_memory':
                    return json.dumps({'version':1, 'facts':[{'text':value['chapter']['body'],
                                      'chapter_ids':[value['chapter']['id']]}],
                                      'events':[], 'relationships':[], 'secrets':[], 'unresolved_threads':[]})
                n = str(len([x for x in self.calls if x.get('task')!='summarize_memory']))
                return json.dumps({'title':'Unique title '+n, 'body':'generated '+n})
        client=Fixture()
        for _ in range(4):
            self.assertEqual(self.enqueue()[0], 202)
            hermes_worker.process(self.db, gen.claim(self.db,'fixture'), client)
        fourth=[x for x in client.calls if x.get('task')!='summarize_memory'][-1]
        self.assertIn('generated 1', fourth['memory']['summary'])
        self.assertEqual([x['body'] for x in fourth['memory']['recent']], ['generated 2','generated 3'])
        self.enqueue('regenerate')
        hermes_worker.process(self.db, gen.claim(self.db,'fixture'), client)
        regen=[x for x in client.calls if x.get('task')!='summarize_memory'][-1]
        self.assertEqual(regen['currentChapter']['body'], 'generated 4')
        self.assertEqual([x['body'] for x in regen['memory']['recent']], ['generated 2','generated 3'])

    def test_summary_model_call_uses_dedicated_system_prompt(self):
        captured=[]
        class Response:
            status=200
            def __enter__(self): return self
            def __exit__(self,*args): pass
            def read(self,n): return json.dumps({'choices':[{'finish_reason':'stop','message':{'role':'assistant','content':'summary'}}]}).encode()
        class Connection:
            def __init__(self,*args,**kwargs): pass
            def request(self,method,path,body,headers): captured.append(json.loads(body))
            def getresponse(self): return Response()
            def close(self): pass
        with patch.dict(os.environ, {'FANFY_HERMES_URL':'http://127.0.0.1:1/v1/chat/completions','FANFY_HERMES_KEY':'test'}):
            client=hermes_worker.Client(); client.transport=Connection
            client.complete(json.dumps({'task':'summarize_memory'}))
        self.assertIn('memory', captured[0]['messages'][0]['content'].lower())
        self.assertNotEqual(captured[0]['messages'][0]['content'], client.prompt)

    def test_exact_replay_remains_readable_when_generation_disabled(self):
        key = str(uuid.uuid4())
        self.assertEqual(self.enqueue(key=key)[0], 202)
        with patch.dict(os.environ, {'FANFY_GENERATION':'off'}):
            self.assertEqual(self.enqueue(key=key)[0], 200)
            self.assertEqual(self.enqueue()[0], 503)

    def test_idempotency_compares_complete_original_request(self):
        key = str(uuid.uuid4())
        request = {'title':'First', 'prompt':'p', 'requestId':key}
        self.assertEqual(gen.enqueue(self.db, 1, request, 'owner')[0], 202)
        self.assertEqual(gen.enqueue(self.db, 1, dict(request, title='Different'), 'owner')[0], 409)
        self.assertEqual(gen.enqueue(self.db, 1, {'kind':'next', 'prompt':'p', 'requestId':key}, 'owner')[0], 409)
        gen.finish(self.db, gen.claim(self.db, 'fixture'), 'body')
        self.assertEqual(gen.enqueue(self.db, 1, request, 'owner')[0], 200)
        v2key = str(uuid.uuid4())
        self.assertEqual(self.enqueue(key=v2key)[0], 202)
        gen.finish(self.db, gen.claim(self.db, 'fixture'), 'body')
        self.assertEqual(self.enqueue(key=v2key)[0], 200)

    def test_uncertain_blocks_new_requests_but_allows_exact_replay(self):
        key = str(uuid.uuid4())
        self.assertEqual(self.enqueue(key=key)[0], 202)
        gen.claim(self.db, 'fixture')
        gen.recover(self.db, 'fixture')
        self.assertEqual(self.enqueue(key=key)[1]['state'], 'uncertain')
        self.assertEqual(self.enqueue()[0], 409)
        self.assertFalse(gen.status(self.db, 1, 'owner')[1]['available'])
        self.assertTrue(gen.quota(self.db, 'owner'))

    def test_uncertain_dispatch_is_not_reclaimed_or_charged(self):
        class Broken:
            def complete(self, snapshot): raise TimeoutError()
        key=str(uuid.uuid4())
        self.enqueue(key=key)
        hermes_worker.process(self.db, gen.claim(self.db,'fixture'), Broken())
        self.assertEqual(self.enqueue(key=key)[1]['state'], 'uncertain')
        self.assertIsNone(gen.claim(self.db,'fixture'))
        self.assertEqual(self.db.execute('SELECT count(*) FROM generation_successes').fetchone()[0], 0)
