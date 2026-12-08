"""Actor-bound manual recovery, called under the administrator transaction."""
import re

UUID = r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'


def perform(db, method, action, data, account, delegate):
    if account is None or not db.execute("SELECT 1 FROM account_roles WHERE account_id=? AND role='admin'", (account,)).fetchone():
        return 403, {'error': 'Administrator required'}
    if method == 'GET' and action == 'status':
        return 200, {'admin': True, 'actorId': str(account)}
    if method == 'GET' and (audit := re.fullmatch(r'manual-audit/(' + UUID + ')', action)):
        status, result = delegate(db, method, action, data, account)
        has_table = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='admin_manual_tombstone'").fetchone()
        if result.get('state') == 'unknown' and has_table and db.execute('SELECT 1 FROM admin_manual_tombstone WHERE actor=? AND request_id=?', (account, audit[1])).fetchone():
            result = {'state': 'cancelled'}
        return status, {**result, 'actorId': str(account)}
    cancel = re.fullmatch(r'manual-cancel/(' + UUID + ')', action)
    mutation = re.fullmatch(r'users/[1-9][0-9]{0,17}/(?:adjustment|role)', action)
    if cancel or (mutation and method == 'POST'):
        db.execute('CREATE TABLE IF NOT EXISTS admin_manual_tombstone (actor INTEGER NOT NULL, request_id TEXT NOT NULL, PRIMARY KEY(actor, request_id))')
        if not isinstance(data, dict) or data.get('expectedActor') != str(account):
            return 403, {'error': 'Actor mismatch'}
        if cancel:
            if method != 'POST' or set(data) != {'expectedActor'}:
                return 400, {'error': 'Invalid request'}
            request = cancel[1]
            row = db.execute('SELECT result,created_at FROM admin_manual_audit WHERE actor=? AND request_id=?', (account, request)).fetchone()
            if row:
                import json
                return 200, {'state': 'applied', 'result': json.loads(row['result']), 'createdAt': row['created_at']}
            db.execute('INSERT OR IGNORE INTO admin_manual_tombstone(actor,request_id) VALUES(?,?)', (account, request))
            return 200, {'state': 'cancelled'}
        data = dict(data)
        del data['expectedActor']
        request = data.get('requestId')
        if isinstance(request, str) and db.execute('SELECT 1 FROM admin_manual_tombstone WHERE actor=? AND request_id=?', (account, request)).fetchone():
            return 409, {'error': 'Operation cancelled'}
    return delegate(db, method, action, data, account)
