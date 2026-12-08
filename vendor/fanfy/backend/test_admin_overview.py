import json
import time
import unittest
from datetime import datetime, timezone
from test_admin_rbac import AdminRbac
import server
import overview


class OverviewHttp(AdminRbac):
    def test_dashboard_poll_does_not_create_visit(self):
        self.assertEqual(self.exchange(path='dashboard', session=self.session)[1]['visitors7d'], 0)
        self.exchange(path='status', session=self.session)
        self.assertEqual(self.exchange(path='dashboard', session=self.session)[1]['visitors7d'], 0)

    def test_visit_requires_session_and_records_unique_account(self):
        import http.client
        def visit(token=None):
            c = http.client.HTTPConnection('127.0.0.1', self.http.server_port, timeout=5)
            h = {'X-Fanfy-Bridge':'x'*40, 'Origin':'http://test', 'Content-Type':'application/json'}
            if token: h['X-Fanfy-Session'] = token
            c.request('POST', '/fanfy/api/visit', body='{}', headers=h)
            r = c.getresponse(); code = r.status; r.read(); c.close(); return code
        self.assertEqual(visit(), 401)
        self.assertEqual(visit(self.session), 204)
        self.assertEqual(visit(self.session), 204)
        self.assertEqual(self.exchange(path='dashboard', session=self.session)[1]['visitors7d'], 1)

    def test_dashboard_runs_retention(self):
        with server.connect() as db:
            db.execute("INSERT INTO overview_visits VALUES (123,'2000-01-01')")
        self.assertEqual(self.exchange(path='dashboard', session=self.session)[0], 200)
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT count(*) FROM overview_visits WHERE day='2000-01-01'").fetchone()[0], 0)

    def test_dashboard_rbac_and_empty_coverage(self):
        code, result = self.exchange(path='dashboard', session=self.session)
        self.assertEqual(code, 200)
        self.assertEqual(result['visitors7d'], 0)
        self.assertEqual(result['starters7d'], 0)
        self.assertEqual(result['queue']['queued'], 0)
        self.assertIsNotNone(result['coverageSince'])
        self.assertEqual(self.exchange(path='dashboard')[0], 403)
        with server.connect() as db:
            db.execute('DELETE FROM account_roles WHERE account_id=1')
        self.assertEqual(self.exchange(path='dashboard', session=self.session)[0], 403)

    def test_dashboard_redacts_content_and_counts_events(self):
        with server.connect() as db:
            db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('secret title','en','','','[]','[]',0)")
            db.execute("INSERT INTO generation_jobs(story_id,request_id,title,prompt,snapshot,provider,state,account_id) VALUES(1,'x','secret title','secret prompt','secret body','fixture','queued',1)")
            db.execute("INSERT INTO overview_job_events(job_id,account_id,event,at) VALUES(1,1,'queued',?)", (int(time.time())-901,))
        code, result = self.exchange(path='dashboard', session=self.session)
        self.assertEqual(code, 200)
        self.assertEqual(result['queue']['queued'], 1)
        self.assertEqual(result['queue']['queuedOver15m'], 1)
        self.assertEqual(result['starters7d'], 1)
        self.assertNotIn('secret', json.dumps(result))

    def test_calendar_boundaries_transitions_and_legacy_unknown(self):
        now = datetime(2026, 12, 4, 21, 30, tzinfo=timezone.utc)  # Dec 5 in Moscow
        t = int(now.timestamp())
        with server.connect() as db:
            db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('private','en','','','[]','[]',0)")
            db.execute("INSERT INTO generation_jobs(story_id,request_id,title,prompt,snapshot,provider,state,account_id) VALUES(1,'x','','','','fixture','running',1)")
            result = overview.dashboard(db, now)
            self.assertEqual(result['queue']['runningAgeUnknown'], 1)
            self.assertEqual(result['chapters7d'], 0)
            for event, when in [('queued', t-900), ('running', t-1800), ('done', t-1800), ('done', t-86400*7), ('failed', t-86400), ('failed', t-86401), ('uncertain', t-5)]:
                db.execute('INSERT INTO overview_job_events(job_id,account_id,event,at) VALUES(1,1,?,?)', (event, when))
            db.execute('INSERT INTO overview_new_chapters(job_id,at) VALUES(1,?)', (t-1800,))
            db.execute('INSERT INTO overview_new_chapters(job_id,at) VALUES(2,?)', (t-86400*7,))
            result = overview.dashboard(db, now)
            self.assertEqual(result['chaptersToday'], 1)
            self.assertEqual(result['chapters7d'], 2)  # inclusive 168-hour boundary
            self.assertEqual(result['failed24h'], 1)
            self.assertEqual(result['uncertain24h'], 1)
            self.assertEqual(result['queue']['runningOver30m'], 1)
            db.execute("UPDATE generation_jobs SET state='done' WHERE id=1")
            self.assertEqual(db.execute("SELECT count(*) FROM overview_job_events WHERE event='done'").fetchone()[0], 3)
            db.execute('DELETE FROM stories WHERE id=1')
            self.assertEqual(db.execute("SELECT count(*) FROM overview_job_events WHERE event='done'").fetchone()[0], 3)

    def test_only_new_chapters_are_counted_once(self):
        with server.connect() as db:
            db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('private','en','','','[]','[]',0)")
            for i, kind in enumerate(('next', 'regenerate'), 1):
                db.execute("INSERT INTO generation_jobs(story_id,request_id,title,prompt,snapshot,provider,state,account_id,kind) VALUES(1,?,'','','','fixture','running',1,?)", (str(i), kind))
                db.execute("UPDATE generation_jobs SET state='done' WHERE id=?", (i,))
            db.execute("UPDATE generation_jobs SET state='running' WHERE id=1")
            db.execute("UPDATE generation_jobs SET state='done' WHERE id=1")
            result = overview.dashboard(db)
            self.assertEqual(result['chaptersToday'], 1)
            self.assertEqual(result['chapters7d'], 1)

    def test_overview_path_and_non_admin_session(self):
        import credit_ledger, oidc
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-reader')
            reader = oidc.create_session(db, 'fixture-reader')
        self.assertEqual(self.exchange(path='status', session=reader)[0], 403)
        self.assertEqual(self.exchange(path='overview', session=reader)[0], 403)
        self.assertEqual(self.exchange(path='status', session=self.session)[0], 200)
        status, result = self.exchange(path='overview', session=self.session)
        self.assertEqual(status, 200)
        self.assertEqual(result['visitors7d'], 0)

if __name__ == '__main__': unittest.main()
