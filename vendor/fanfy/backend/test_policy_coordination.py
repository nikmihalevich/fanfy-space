"""Synthetic policy writer/role removal coordination regression."""
import concurrent.futures
import json
import os
import subprocess
import uuid
from pathlib import Path
from unittest.mock import patch

import credit_ledger
import policy_update
import server
from test_admin_rbac import AdminRbac


class PolicyCoordination(AdminRbac):
    def test_updater_replace_failure_leaves_policy_unchanged(self):
        policy = Path(os.environ['FANFY_ACCESS_POLICY'])
        original = policy.read_bytes()
        proposal = Path(self.tmp.name) / 'new.json'
        proposal.write_text(json.dumps({'version':1, 'allowed_account_ids':[1], 'public_story_ids':[]}))
        with patch.object(policy_update.os, 'replace', side_effect=OSError('injected')):
            with self.assertRaises(OSError):
                policy_update.update(str(policy), str(server.DB), str(proposal))
        self.assertEqual(policy.read_bytes(), original)
        self.assertEqual(list(policy.parent.glob('.fanfy-policy-*')), [])

    def test_updater_rejects_losing_last_admin_and_invalid_policy(self):
        policy = Path(os.environ['FANFY_ACCESS_POLICY'])
        original = policy.read_bytes()
        proposal = Path(self.tmp.name) / 'new.json'
        for raw in (b'{"version":1,"allowed_account_ids":[],"public_story_ids":[]}',
                    b'{"version":1,"version":1,"allowed_account_ids":[1],"public_story_ids":[]}'):
            proposal.write_bytes(raw)
            result = subprocess.run([os.sys.executable, 'policy_update.py', '--policy', str(policy), '--db', str(server.DB), '--input', str(proposal)], cwd=Path(__file__).parent, capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(policy.read_bytes(), original)

    def test_missing_lock_fails_closed(self):
        os.unlink(os.environ['FANFY_ACCESS_POLICY'] + '.lock')
        data = {'role':'user','reason':'fixture','confirm':True,'requestId':str(uuid.uuid4()),'expectedActor':'1'}
        self.assertEqual(self.exchange('POST', 'users/1/role', self.session, data=data)[0], 503)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM account_roles').fetchone()[0], 1)

    def test_demotion_audit_failure_rolls_back(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
            db.execute("INSERT INTO account_roles VALUES(2,'admin')")
            db.execute("CREATE TRIGGER reject_demotion BEFORE INSERT ON admin_manual_audit BEGIN SELECT RAISE(ABORT, 'fixture'); END")
        data = {'role':'user','reason':'fixture','confirm':True,'requestId':str(uuid.uuid4()),'expectedActor':'1'}
        self.assertEqual(self.exchange('POST', 'users/2/role', self.session, data=data)[0], 500)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT count(*) FROM account_roles').fetchone()[0], 2)
            self.assertEqual(db.execute('SELECT count(*) FROM admin_manual_audit').fetchone()[0], 0)

    def test_policy_update_races_role_removal(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
            db.execute("INSERT INTO account_roles VALUES(2,'admin')")
        proposal = Path(self.tmp.name) / 'new.json'
        proposal.write_text(json.dumps({'version':1, 'allowed_account_ids':[2], 'public_story_ids':[]}))
        def update():
            return subprocess.run([os.sys.executable, 'policy_update.py', '--policy', os.environ['FANFY_ACCESS_POLICY'], '--db', str(server.DB), '--input', str(proposal)], cwd=Path(__file__).parent, capture_output=True).returncode
        def revoke():
            data = {'role':'user','reason':'fixture','confirm':True,'requestId':str(uuid.uuid4()),'expectedActor':'1'}
            return self.exchange('POST', 'users/2/role', self.session, data=data)[0]
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            u, r = pool.submit(update), pool.submit(revoke)
            result = u.result(), r.result()
        self.assertIn(result, [(0,403), (0,409), (1,200)])
        policy = json.loads(Path(os.environ['FANFY_ACCESS_POLICY']).read_text())
        with server.connect() as db:
            admins = {row[0] for row in db.execute("SELECT account_id FROM account_roles WHERE role='admin'")}
        self.assertTrue(admins.intersection(policy['allowed_account_ids']))
