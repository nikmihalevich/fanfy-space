"""Read-only admin account and credit ledger HTTP regressions."""
import json
from unittest.mock import patch
import credit_ledger
import server
from test_admin_rbac import AdminRbac


class AdminUsersCreditsTest(AdminRbac):
    def test_admin_can_list_users_but_anonymous_cannot(self):
        self.assertEqual(self.exchange(path='users')[0], 403)
        status, response = self.exchange(path='users', session=self.session)
        self.assertEqual(status, 200)
        self.assertEqual(response['items'], [{'id': '1', 'role': 'admin', 'total': 10, 'reserved': 0, 'available': 10}])

    def test_balances_pagination_and_history_are_private_and_read_only(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-reader-secret')
            db.execute("INSERT INTO credit_reservations VALUES('hold',2,'held')")
            db.execute("INSERT INTO credit_entries(account_id,amount,reason,reference) VALUES(2,-1,'chapter','charge:job:999')")
        code, result = self.exchange(path='users?limit=1', session=self.session)
        self.assertEqual(code, 200)
        self.assertEqual(result['items'], [{'id':'2','role':'user','total':9,'reserved':1,'available':8}])
        self.assertEqual(result['nextBefore'], '2')
        self.assertEqual(self.exchange(path='users?before=2', session=self.session)[1]['items'][0]['id'], '1')
        self.assertEqual(self.exchange(path='users?id=2', session=self.session)[1]['items'][0]['id'], '2')
        code, detail = self.exchange(path='users/2?limit=1', session=self.session)
        self.assertEqual(code, 200)
        self.assertEqual(detail['account'], {'id':'2','role':'user','total':9,'reserved':1,'available':8})
        self.assertNotIn('reference', detail['items'][0])
        self.assertIsNone(detail['items'][0]['jobId'])
        self.assertNotIn('secret', json.dumps(detail))
        self.assertEqual(len(self.exchange(path='users/2?limit=1&before=' + str(detail['nextBefore']), session=self.session)[1]['items']), 1)
        self.assertEqual(self.exchange(path='users/999', session=self.session)[0], 404)
        self.assertEqual(self.exchange('POST', path='users/2', session=self.session, data={})[0], 404)
        for query in ('limit=0', 'limit=101', 'id=0', 'id=1&id=2', 'unknown=x'):
            self.assertEqual(self.exchange(path='users?' + query, session=self.session)[0], 400)

    def test_job_links_only_for_existing_jobs_of_same_account(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-reader')
            db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('private','en','','','[]','[]',0)")
            for i, owner in ((1, 2), (2, 1)):
                db.execute("INSERT INTO generation_jobs(story_id,request_id,title,prompt,snapshot,provider,state,account_id) VALUES(1,?,'secret','secret','secret','fixture','done',?)", (str(i), owner))
                db.execute("INSERT INTO credit_entries(account_id,amount,reason,reference) VALUES(2,-1,'chapter',?)", ('charge:job:' + str(i),))
        code, result = self.exchange(path='users/2', session=self.session)
        self.assertEqual(code, 200)
        jobs = [entry['jobId'] for entry in result['items']]
        self.assertEqual(jobs, [None, '1', None])
        self.assertNotIn('secret', json.dumps(result))

    def test_journal_exact_job_filter(self):
        with server.connect() as db:
            db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('s','en','','','[]','[]',0)")
            for i in range(2):
                db.execute("INSERT INTO generation_jobs(story_id,request_id,title,prompt,snapshot,provider,state,account_id) VALUES(1,?,'','','','fixture','done',1)", (str(i),))
        status, result = self.exchange(path='journal?job=2', session=self.session)
        self.assertEqual(status, 200)
        self.assertEqual([item['id'] for item in result['items']], ['2'])

    def test_summary_and_history_share_authorized_snapshot(self):
        with server.connect() as db:
            db.execute('PRAGMA journal_mode=WAL')
        original = server.session_account
        def change_after_session(db, token):
            account = original(db, token)
            with server.connect() as other:
                other.execute("INSERT INTO credit_entries(account_id,amount,reason,reference) VALUES(1,3,'adjustment','fixture')")
                other.execute('DELETE FROM account_roles WHERE account_id=1')
            return account
        with patch.object(server, 'session_account', side_effect=change_after_session):
            code, result = self.exchange(path='users/1', session=self.session)
        self.assertEqual(code, 200)
        self.assertEqual(result['account']['total'], 10)
        self.assertEqual(sum(row['amount'] for row in result['items']), 10)
        self.assertEqual(self.exchange(path='users/1', session=self.session)[0], 403)

    def test_read_does_not_acquire_writer_lock_and_role_revocation_applies(self):
        with server.connect() as db:
            db.execute('BEGIN IMMEDIATE')
            self.assertEqual(self.exchange(path='users', session=self.session)[0], 200)
            db.rollback()
        with server.connect() as db:
            db.execute("DELETE FROM account_roles WHERE account_id=1")
        self.assertEqual(self.exchange(path='users', session=self.session)[0], 403)
