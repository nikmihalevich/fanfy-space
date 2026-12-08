import os
import sqlite3
import unittest
import tempfile

import credit_ledger
from test_server_helpers import access_policy
from unittest.mock import patch

import oidc


class OIDCTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:', isolation_level=None)
        self.db.row_factory = sqlite3.Row
        oidc.initialize(self.db)
        credit_ledger.initialize(self.db)
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        policy = access_policy(self.tmp.name, [1])
        env = patch.dict(os.environ, {'FANFY_ACCESS_POLICY': policy})
        env.start(); self.addCleanup(env.stop)

    def tearDown(self):
        self.db.close()

    def test_login_state_is_one_use_and_bound_to_browser(self):
        state, verifier, nonce = oidc.begin(self.db, 'browser-token')
        self.assertIsNone(oidc.consume(self.db, state, 'wrong-browser'))
        self.assertEqual((verifier, nonce), oidc.consume(self.db, state, 'browser-token'))
        self.assertIsNone(oidc.consume(self.db, state, 'browser-token'))

    def test_session_revocation(self):
        credit_ledger.get_or_create(self.db, '123')
        session = oidc.create_session(self.db, '123')
        self.assertEqual('123', oidc.subject(self.db, session))
        oidc.logout(self.db, session)
        self.assertIsNone(oidc.subject(self.db, session))


class TokenTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import jwt
        from cryptography.hazmat.primitives.asymmetric import rsa
        cls.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        cls.jwk = __import__('json').loads(jwt.algorithms.RSAAlgorithm.to_jwk(cls.key.public_key()))
        cls.jwk.update(kid='test', use='sig')

    def verify(self, **overrides):
        import jwt, time
        claims = dict(iss=oidc.ISSUER, aud='client', sub='subject', nonce='nonce', iat=int(time.time()), exp=int(time.time())+60)
        claims.update(overrides)
        token = jwt.encode(claims, self.key, algorithm='RS256', headers={'kid':'test'})
        def fake(url, data=None):
            return {'id_token':token} if url == oidc.TOKEN else {'keys':[self.jwk]}
        with patch.object(oidc, 'fetch_json', side_effect=fake):
            return oidc.exchange('code', 'verifier', 'nonce', 'client', 'secret', 'https://example.test/fanfy/api/auth/callback')

    def test_signed_google_identity(self):
        self.assertEqual(self.verify(), 'subject')

    def test_reject_invalid_claims(self):
        for claims in ({'iss':'https://evil.test'}, {'aud':'other'}, {'nonce':'wrong'}, {'exp':1}, {'sub':''}):
            with self.subTest(claims=claims), self.assertRaises(Exception): self.verify(**claims)

    def test_reject_wrong_signing_key(self):
        from cryptography.hazmat.primitives.asymmetric import rsa
        import jwt, time, json
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        token = jwt.encode(dict(iss=oidc.ISSUER, aud='client', sub='s', nonce='nonce', iat=int(time.time()), exp=int(time.time())+60), key, algorithm='RS256', headers={'kid':'test'})
        with patch.object(oidc, 'fetch_json', side_effect=[{'id_token':token},{'keys':[self.jwk]}]), self.assertRaises(jwt.InvalidSignatureError):
            oidc.exchange('code','verifier','nonce','client','secret','https://example.test/fanfy/api/auth/callback')


class HTTPFlow(unittest.TestCase):
    def test_fake_provider_end_to_end_and_csrf(self):
        import base64, hashlib, http.client, json, tempfile, threading, time
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        from pathlib import Path
        from urllib.parse import parse_qs, urlsplit
        import jwt, server
        from cryptography.hazmat.primitives.asymmetric import rsa
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key())); jwk.update(kid='test', use='sig')
        provider_state = {}
        class Provider(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                raw = json.dumps({'keys':[jwk]}).encode(); self.send_response(200); self.send_header('Content-Length', str(len(raw))); self.end_headers(); self.wfile.write(raw)
            def do_POST(self):
                data = parse_qs(self.rfile.read(int(self.headers['Content-Length'])).decode())
                challenge = base64.urlsafe_b64encode(hashlib.sha256(data['code_verifier'][0].encode()).digest()).rstrip(b'=').decode()
                if challenge != provider_state['challenge'] or data['code'] != ['valid'] or data['client_secret'] != ['secret']:
                    self.send_error(400); return
                token = jwt.encode(dict(iss=oidc.ISSUER, aud='client', sub='google-123', nonce=provider_state['nonce'], iat=int(time.time()), exp=int(time.time())+60), key, algorithm='RS256', headers={'kid':'test'})
                raw=json.dumps({'id_token':token}).encode(); self.send_response(200); self.send_header('Content-Length',str(len(raw))); self.end_headers(); self.wfile.write(raw)
        provider=ThreadingHTTPServer(('127.0.0.1',0),Provider); threading.Thread(target=provider.serve_forever,daemon=True).start()
        self.addCleanup(provider.server_close); self.addCleanup(provider.shutdown)
        tmp=tempfile.TemporaryDirectory(); self.addCleanup(tmp.cleanup)
        policy = access_policy(tmp.name, [1, 2], range(1, 1001))
        env={'FANFY_ACCESS_POLICY':policy,'FANFY_GOOGLE_CLIENT_ID':'client','FANFY_GOOGLE_CLIENT_SECRET':'secret','FANFY_ORIGIN':'https://example.test','FANFY_GENERATION':'fixture'}
        with patch.dict(os.environ,env), patch.object(server,'DB',Path(tmp.name)/'db.sqlite'), patch.object(server,'ORIGIN','https://example.test'), patch.object(oidc,'TOKEN',f'http://127.0.0.1:{provider.server_port}/token'), patch.object(oidc,'JWKS',f'http://127.0.0.1:{provider.server_port}/keys'):
            server.initialize()
            # Both synthetic verified subjects pre-exist before any fake callback.
            with server.connect() as db:
                first_id = credit_ledger.get_or_create(db, 'google-123')
                second_id = credit_ledger.get_or_create(db, 'second-subject')
            api=ThreadingHTTPServer(('127.0.0.1',0),server.Handler); threading.Thread(target=api.serve_forever,daemon=True).start()
            try:
                def request(method,path,headers={}):
                    conn=http.client.HTTPConnection('127.0.0.1',api.server_port,timeout=5); conn.request(method,path,headers=headers); r=conn.getresponse(); result=(r.status,r.getheaders(),r.read()); conn.close(); return result
                status, headers, _=request('GET','/fanfy/api/auth/login'); self.assertEqual(status,302)
                loc=dict(headers)['Location']; query=parse_qs(urlsplit(loc).query); provider_state.update(challenge=query['code_challenge'][0],nonce=query['nonce'][0])
                browser=[v for k,v in headers if k.lower()=='set-cookie'][0].split(';')[0]
                callback='/fanfy/api/auth/callback?state='+query['state'][0]+'&code=valid&scope=openid'
                self.assertEqual(request('GET',callback)[0],400)
                status, headers, _=request('GET',callback,{'Cookie':browser}); self.assertEqual(status,303)
                session=[v.split(';')[0] for k,v in headers if k.lower()=='set-cookie' and v.startswith('fanfy_session=')][0]
                self.assertEqual(request('GET',callback,{'Cookie':browser})[0],400)
                token = session.split('=', 1)[1]
                account_headers = {'X-Fanfy-Session': token}
                account = json.loads(request('GET','/fanfy/api/account',account_headers)[2])
                self.assertEqual(account['balance'], 10)
                self.assertEqual(json.loads(request('GET','/fanfy/api/account/history',account_headers)[2])[0]['kind'], 'grant')
                import uuid
                with server.connect() as db:
                    legacy = db.execute("INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) VALUES('legacy','','','','[]','[]',0)").lastrowid
                    self.assertEqual(credit_ledger.get_or_create(db, 'second-subject'), second_id)
                    self.assertEqual(credit_ledger.get_or_create(db, 'google-123'), first_id)
                    self.assertEqual(db.execute('SELECT count(*) FROM credit_entries').fetchone()[0], 2)
                    self.assertEqual(credit_ledger.balance(db, first_id), 10)
                    token2 = oidc.create_session(db, 'second-subject')
                self.assertEqual(json.loads(request('GET','/fanfy/api/account/stories',account_headers)[2]), [])
                self.assertEqual(json.loads(request('GET','/fanfy/api/account/stories',{'X-Fanfy-Session':token2})[2]), [])
                data = json.dumps({'title':'Test','prompt':'','requestId':str(uuid.uuid4())})
                h = dict(account_headers, Origin='https://example.test', **{'Content-Type':'application/json','X-Fanfy-Client':'a'*64})
                conn=http.client.HTTPConnection('127.0.0.1',api.server_port,timeout=5); conn.request('POST','/fanfy/api/stories',body=data,headers=h); response=conn.getresponse(); created=json.loads(response.read()); conn.close()
                self.assertEqual(response.status, 201)
                self.assertEqual(created['generation']['status'], 202)
                self.assertEqual(request('GET','/fanfy/api/account/stories')[0],401)
                owned = json.loads(request('GET','/fanfy/api/account/stories',account_headers)[2])
                self.assertEqual([s['id'] for s in owned], [created['id']])
                self.assertNotEqual(created['id'], legacy)
                self.assertEqual(json.loads(request('GET','/fanfy/api/account/stories',{'X-Fanfy-Session':token2})[2]), [])
                conn=http.client.HTTPConnection('127.0.0.1',api.server_port,timeout=5)
                conn.request('POST','/fanfy/api/stories',body=data,headers=dict(h, **{'X-Fanfy-Session':token2})); response=conn.getresponse(); response.read(); conn.close()
                self.assertEqual(response.status,403)
                self.assertEqual([s['id'] for s in json.loads(request('GET','/fanfy/api/account/stories',account_headers)[2])], [created['id']])
                self.assertIn(legacy, [s['id'] for s in json.loads(request('GET','/fanfy/api/stories')[2])])
                import generation
                with server.connect() as db: generation.finish(db, generation.claim(db, 'fixture'), 'chapter')
                self.assertEqual(json.loads(request('GET','/fanfy/api/account',account_headers)[2])['balance'], 9)
                self.assertEqual(len(json.loads(request('GET','/fanfy/api/account/history',account_headers)[2])), 2)
                self.assertEqual(request('POST','/fanfy/api/auth/logout',{'Cookie':session,'Origin':'https://evil.test','Content-Length':'0'})[0],403)
                self.assertEqual(request('POST','/fanfy/api/auth/logout',{'Cookie':session,'Origin':'https://example.test','Content-Length':'0'})[0],200)
                self.assertEqual(request('GET','/fanfy/api/account',account_headers)[0],401)
            finally:
                api.shutdown(); api.server_close()
