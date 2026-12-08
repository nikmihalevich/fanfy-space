"""Summary transport contract using disposable HTTP and account fixtures."""
from test_public_access_visibility import PublicAccessVisibility
import server


class CatalogSummary(PublicAccessVisibility):
    def test_visibility_order_empty_chapters_and_response_size(self):
        with server.connect() as db:
            empty = db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('empty','ru','fandom','fallback','[]','[\"tag\"]',1)").lastrowid
            db.execute('UPDATE chapters SET body=? WHERE id=?', ('long text ' * 5000, self.cid))
        self.assertEqual(self.request('GET', 'stories/summaries'), (200, []))
        self.policy(published=(self.sid,))
        self.assertEqual([x['id'] for x in self.request('GET', 'stories/summaries')[1]], [self.sid])
        status, items = self.request('GET', 'stories/summaries', sessions=(self.sessions[0],))
        self.assertEqual(status, 200)
        self.assertEqual([x['id'] for x in items], [empty, self.sid])
        self.assertEqual((items[0]['chapterCount'], items[0]['excerpt'], items[0]['world']), (0, '', 'fallback'))
        import json
        summary_size = len(json.dumps(items).encode())
        full_size = len(json.dumps(self.request('GET', 'stories', sessions=(self.sessions[0],))[1]).encode())
        self.assertLess(summary_size * 10, full_size)
        self.assertEqual(self.request('GET', 'stories/summaries', sessions=(self.sessions[2],))[1][0]['id'], self.sid)
        self.assertEqual(self.request('GET', 'account/stories/summaries', sessions=(self.sessions[2],))[0], 401)

    def test_excerpt_preserves_embedded_nul(self):
        with server.connect() as db:
            db.execute('UPDATE chapters SET body=? WHERE id=?', ('A\x00BC', self.cid))
        self.policy(published=(self.sid,))
        status, items = self.request('GET', 'stories/summaries')
        self.assertEqual(status, 200)
        self.assertEqual(items[0]['excerpt'], 'A\x00BC')

    def test_account_summaries_require_session_and_scope_to_account(self):
        self.assertEqual(self.request('GET', 'account/stories/summaries')[0], 401)
        self.assertEqual(self.request('GET', 'account/stories/summaries', sessions=(self.sessions[1],)), (200, []))
        status, items = self.request('GET', 'account/stories/summaries', sessions=(self.sessions[0],))
        self.assertEqual(status, 200)
        self.assertEqual([x['id'] for x in items], [self.sid])
        self.assertEqual(items[0]['chapterCount'], 1)
        self.assertNotIn('chapters', items[0])

    def test_summary_is_concise_and_legacy_reader_stays_complete(self):
        body = '😀' * 200 + ' FIRST_PRIVATE_TAIL'
        with server.connect() as db:
            db.execute('UPDATE chapters SET body=? WHERE id=?', (body, self.cid))
            db.execute('INSERT INTO chapters(story_id,title,body,prompt) VALUES(?,?,?,?)',
                       (self.sid, 'next', 'SECOND_PRIVATE_TAIL' * 500, 'SECRET_PROMPT'))
        self.policy(published=(self.sid,))
        status, values = self.request('GET', 'stories/summaries')
        self.assertEqual(status, 200)
        self.assertEqual(len(values), 1)
        item = values[0]
        self.assertEqual(item['chapterCount'], 2)
        self.assertEqual(item['excerpt'], '😀' * 156)
        self.assertNotIn('chapters', item)
        self.assertNotIn('PRIVATE_TAIL', str(item))
        status, legacy = self.request('GET', 'stories')
        self.assertEqual(status, 200)
        self.assertEqual(legacy[0]['chapters'][0]['body'], body)
