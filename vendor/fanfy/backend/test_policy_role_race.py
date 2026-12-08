"""An uncooperative root policy replacement is outside the locking guarantee."""
import json
import os
from pathlib import Path
import uuid

import credit_ledger
import server
from test_admin_rbac import AdminRbac


class PolicyRoleRace(AdminRbac):
    def test_direct_policy_replacement_can_bypass_protocol(self):
        with server.connect() as db:
            credit_ledger.get_or_create(db, 'fixture-target')
            db.execute("INSERT INTO account_roles VALUES(2,'admin')")
        data = {'role':'user','reason':'fixture','confirm':True,
                'requestId':str(uuid.uuid4()),'expectedActor':'1'}
        self.assertEqual(self.exchange('POST', 'users/2/role', self.session, data=data)[0], 200)
        path = Path(os.environ['FANFY_ACCESS_POLICY'])
        replacement = path.with_suffix('.next')
        replacement.write_text(json.dumps({'version':1, 'allowed_account_ids':[2], 'public_story_ids':[]}))
        replacement.chmod(0o644)
        os.replace(replacement, path)  # Deliberately violates operator protocol.
        self.assertEqual(self.request(self.session), 403)
        with server.connect() as db:
            self.assertEqual([r[0] for r in db.execute('SELECT account_id FROM account_roles')], [1])
