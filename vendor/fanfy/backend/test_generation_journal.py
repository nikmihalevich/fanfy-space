import json
from test_admin_rbac import AdminRbac
import server
from unittest.mock import patch


class GenerationJournalTest(AdminRbac):
    def test_role_revocation_between_session_and_query_uses_one_snapshot(self):
        with server.connect() as db:
            db.execute('PRAGMA journal_mode=WAL')
        original = server.session_account
        def revoke_after_session(db, token):
            account = original(db, token)
            with server.connect() as other:
                other.execute('DELETE FROM account_roles WHERE account_id=1')
            return account
        with patch.object(server, 'session_account', side_effect=revoke_after_session):
            self.assertEqual(self.exchange(path='journal', session=self.session)[0], 200)
        self.assertEqual(self.exchange(path='journal', session=self.session)[0], 403)

    def test_journal_reads_while_another_connection_holds_writer_lock(self):
        with server.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            self.assertEqual(self.exchange(path='journal', session=self.session)[0], 200)
            db.rollback()

    def test_filtered_keyset_plans_use_indexes_without_sorting(self):
        with server.connect() as db:
            for where, args in [('account_id=?', (1,)), ('state=?', ('failed',)),
                                ('account_id=? AND state=?', (1, 'failed'))]:
                plan = ' '.join(r[3] for r in db.execute(
                    'EXPLAIN QUERY PLAN SELECT id FROM generation_jobs WHERE ' + where +
                    ' AND id < ? ORDER BY id DESC LIMIT ?', (*args, 1000, 26)))
                self.assertIn('INDEX', plan)
                self.assertNotIn('TEMP B-TREE', plan)

    def test_journal_requires_admin_and_redacts_historical_fields(self):
        with server.connect() as db:
            db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('secret story','en','','','[]','[]',0)")
            db.execute("INSERT INTO generation_jobs(story_id,request_id,title,prompt,snapshot,provider,state,account_id) VALUES(1,'x','secret title','secret prompt','secret body','fixture','failed',1)")
        self.assertEqual(self.exchange(path='journal')[0], 403)
        status, result = self.exchange(path='journal', session=self.session)
        self.assertEqual(status, 200)
        self.assertEqual(result['items'][0]['state'], 'failed')
        self.assertIsNone(result['items'][0]['model'])
        self.assertIsNone(result['items'][0]['queuedAt'])
        self.assertNotIn('secret', json.dumps(result))

    def test_filter_pagination_validation_and_role_revocation(self):
        with server.connect() as db:
            db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('s','en','','','[]','[]',0)")
            for i, state in enumerate(('done', 'failed', 'failed'), 1):
                db.execute("INSERT INTO generation_jobs(story_id,request_id,title,prompt,snapshot,provider,state,account_id) VALUES(1,?,'','','','fixture',?,?)", (str(i), state, 1 if i != 2 else None))
        code, page = self.exchange(path='journal?status=failed&limit=1', session=self.session)
        self.assertEqual(code, 200)
        self.assertEqual([x['id'] for x in page['items']], ['3'])
        self.assertEqual(page['nextBefore'], '3')
        code, page = self.exchange(path='journal?status=failed&limit=1&before=3', session=self.session)
        self.assertEqual([x['id'] for x in page['items']], ['2'])
        self.assertIsNone(page['nextBefore'])
        self.assertEqual([x['id'] for x in self.exchange(path='journal?account=1', session=self.session)[1]['items']], ['3', '1'])
        for query in ('status=no', 'limit=0', 'limit=101', 'account=-1', 'account=1&account=2', 'secret=x', 'before=99999999999999999999', 'limit='):
            self.assertEqual(self.exchange(path='journal?' + query, session=self.session)[0], 400, query)
        self.assertEqual(self.exchange('POST', path='journal', session=self.session, data={})[0], 404)
        with server.connect() as db:
            db.execute('DELETE FROM account_roles WHERE account_id=1')
        self.assertEqual(self.exchange(path='journal', session=self.session)[0], 403)

    def test_story_deletion_removes_journal_entry(self):
        with server.connect() as db:
            db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('s','en','','','[]','[]',0)")
            db.execute("INSERT INTO generation_jobs(story_id,request_id,title,prompt,snapshot,provider,state,account_id) VALUES(1,'x','','','','fixture','done',1)")
        self.assertEqual(len(self.exchange(path='journal', session=self.session)[1]['items']), 1)
        with server.connect() as db:
            db.execute('DELETE FROM stories WHERE id=1')
        self.assertEqual(self.exchange(path='journal', session=self.session)[1]['items'], [])
