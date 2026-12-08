"""Administrator settings authorized by the current account role."""
from pathlib import Path
from urllib.parse import parse_qsl
import re
import json
import credit_ledger
import access_policy

from model_selection import valid_model
import overview

PROMPT = Path(__file__).resolve().parents[1] / 'docs/ai/coauthor-system-prompt.ru.txt'


def initialize(db):
    # Existing legacy auth tables, if present, are deliberately left untouched.
    db.execute('CREATE TABLE IF NOT EXISTS admin_settings (id INTEGER PRIMARY KEY CHECK(id=1), model TEXT NOT NULL, prompt TEXT NOT NULL, revision INTEGER NOT NULL)')
    db.execute("CREATE TABLE IF NOT EXISTS account_roles (account_id INTEGER PRIMARY KEY REFERENCES credit_accounts(id) ON DELETE CASCADE, role TEXT NOT NULL CHECK(role='admin'))")
    db.execute('''CREATE TABLE IF NOT EXISTS admin_manual_audit (
        actor INTEGER NOT NULL REFERENCES credit_accounts(id), request_id TEXT NOT NULL,
        target INTEGER NOT NULL REFERENCES credit_accounts(id), action TEXT NOT NULL,
        payload TEXT NOT NULL, result TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT (unixepoch()),
        PRIMARY KEY(actor, request_id))''')


def load_settings(db):
    """Return (model, prompt, revision) for a worker using the same SQLite DB."""
    row = db.execute('SELECT model,prompt,revision FROM admin_settings WHERE id=1').fetchone()
    return tuple(row) if row else ('gpt-6.1-terra', PROMPT.read_text(encoding='utf-8'), 0)


def settings_dict(db):
    model, prompt, revision = load_settings(db)
    return {'model':model, 'prompt':prompt, 'revision':revision}


def perform_rbac(db, method, action, data, account):
    """Called in the same transaction as account-session verification."""
    if account is None or not db.execute("SELECT 1 FROM account_roles WHERE account_id=? AND role='admin'", (account,)).fetchone():
        return 403, {'error': 'Administrator required'}
    # Absence is deliberately called unknown: a delayed POST may still commit.
    audit = re.fullmatch(r'manual-audit/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})', action)
    if audit and method == 'GET':
        row = db.execute('SELECT result,created_at FROM admin_manual_audit WHERE actor=? AND request_id=?', (account, audit[1])).fetchone()
        return 200, ({'state':'applied', 'result':json.loads(row['result']), 'createdAt':row['created_at']} if row else {'state':'unknown'})
    mutation = re.fullmatch(r'users/([1-9][0-9]{0,17})/(adjustment|role)', action)
    if mutation and method == 'POST':
        target, kind = int(mutation[1]), mutation[2]
        key = 'amount' if kind == 'adjustment' else 'role'
        if not isinstance(data, dict) or set(data) != {key, 'reason', 'confirm', 'requestId'}:
            return 400, {'error':'Invalid request'}
        reason, request = data['reason'], data['requestId']
        if data['confirm'] is not True or not isinstance(reason, str) or not reason.strip() or len(reason) > 500 or not isinstance(request, str) or not re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}', request):
            return 400, {'error':'Invalid request'}
        value = data[key]
        if kind == 'adjustment' and (type(value) is not int or value == 0 or abs(value) > 1000000):
            return 400, {'error':'Invalid amount'}
        if kind == 'role' and value not in ('user', 'admin'):
            return 400, {'error':'Invalid role'}
        payload = json.dumps({'target':target, 'action':kind, key:value, 'reason':reason}, ensure_ascii=False, sort_keys=True)
        old = db.execute('SELECT payload,result FROM admin_manual_audit WHERE actor=? AND request_id=?', (account, request)).fetchone()
        if old:
            return (200, json.loads(old['result'])) if old['payload'] == payload else (409, {'error':'Request ID conflict'})
        if not db.execute('SELECT 1 FROM credit_accounts WHERE id=?', (target,)).fetchone():
            return 404, {'error':'Not found'}
        if kind == 'adjustment':
            before = credit_ledger.balance(db, target)
            available = credit_ledger.available(db, target)
            if available + value < 0 or abs(before + value) > 9007199254740991:
                return 409, {'error':'Insufficient available credits or balance limit'}
            after = before + value
            db.execute("INSERT INTO credit_entries(account_id,amount,reason,reference) VALUES(?,?,'adjustment',?)", (target, value, 'manual:' + str(account) + ':' + request))
        else:
            before = 'admin' if db.execute("SELECT 1 FROM account_roles WHERE account_id=? AND role='admin'", (target,)).fetchone() else 'user'
            if before == value: return 409, {'error':'Role unchanged'}
            if target == account and value == 'user':
                return 409, {'error':'Self-demotion requires another administrator'}
            if before == 'admin':
                allowed = set(access_policy.read_policy()['allowed_account_ids'])
                remaining = db.execute("SELECT account_id FROM account_roles WHERE role='admin' AND account_id != ?", (target,))
                if not any(row[0] in allowed for row in remaining):
                    return 409, {'error':'Last admitted administrator'}
            if value == 'admin': db.execute("INSERT INTO account_roles(account_id,role) VALUES(?,'admin')", (target,))
            else: db.execute('DELETE FROM account_roles WHERE account_id=?', (target,))
            after = value
        result = {'target':str(target), 'action':kind, 'before':before, 'after':after}
        db.execute('INSERT INTO admin_manual_audit(actor,request_id,target,action,payload,result) VALUES(?,?,?,?,?,?)',
                   (account, request, target, kind, payload, json.dumps(result, ensure_ascii=False)))
        return 200, result
    if action == 'status' and method == 'GET':
        return 200, {'admin': True}
    if action in ('dashboard', 'overview') and method == 'GET':
        overview.prune(db)
        return 200, overview.dashboard(db)
    user_action = re.fullmatch(r'users(?:/([1-9][0-9]{0,17}))?', action)
    if user_action and method == 'GET':
        try:
            if not isinstance(data, str) or len(data) > 256: raise ValueError()
            pairs = parse_qsl(data, keep_blank_values=True, strict_parsing=True, max_num_fields=3) if data else []
            args = dict(pairs)
            allowed = {'before', 'limit'} if user_action[1] else {'id', 'before', 'limit'}
            if len(args) != len(pairs) or set(args) - allowed: raise ValueError()
            for value in args.values():
                if not re.fullmatch(r'[1-9][0-9]{0,17}', value): raise ValueError()
            limit = int(args.get('limit', '25'))
            if limit > 100: raise ValueError()
        except ValueError:
            return 400, {'error': 'Invalid users query'}
        summary = '''SELECT a.id, CASE WHEN r.role='admin' THEN 'admin' ELSE 'user' END role,
            (SELECT COALESCE(SUM(amount),0) FROM credit_entries WHERE account_id=a.id) total,
            (SELECT COUNT(*) FROM credit_reservations WHERE account_id=a.id AND state='held') reserved
            FROM credit_accounts a LEFT JOIN account_roles r ON r.account_id=a.id'''
        def account_item(row):
            return {'id':str(row['id']), 'role':row['role'], 'total':row['total'],
                    'reserved':row['reserved'], 'available':row['total'] - row['reserved']}
        if not user_action[1]:
            conditions, values = [], []
            for key, op in (('id', '='), ('before', '<')):
                if key in args:
                    conditions.append('a.id ' + op + ' ?'); values.append(int(args[key]))
            rows = db.execute(summary + (' WHERE ' + ' AND '.join(conditions) if conditions else '') +
                              ' ORDER BY a.id DESC LIMIT ?', (*values, limit + 1)).fetchall()
            items = [account_item(row) for row in rows[:limit]]
            return 200, {'items':items, 'nextBefore':items[-1]['id'] if len(rows) > limit else None}
        account_id = int(user_action[1])
        row = db.execute(summary + ' WHERE a.id=?', (account_id,)).fetchone()
        if not row: return 404, {'error':'Not found'}
        before = int(args['before']) if 'before' in args else 9223372036854775807
        rows = db.execute('SELECT id,amount,reason,reference,created_at FROM credit_entries WHERE account_id=? AND id<? ORDER BY id DESC LIMIT ?', (account_id, before, limit + 1)).fetchall()
        items = []
        for entry in rows[:limit]:
            match = re.fullmatch(r'charge:job:([1-9][0-9]{0,17})', entry['reference']) if entry['reason'] == 'chapter' else None
            job = int(match[1]) if match else None
            if job is not None and not db.execute('SELECT 1 FROM generation_jobs WHERE id=? AND account_id=?', (job, account_id)).fetchone(): job = None
            items.append({'id':str(entry['id']), 'amount':entry['amount'],
                          'reason':entry['reason'] if entry['reason'] in ('welcome', 'chapter') else 'other',
                          'createdAt':entry['created_at'], 'jobId':str(job) if job is not None else None})
        return 200, {'account':account_item(row), 'items':items, 'nextBefore':items[-1]['id'] if len(rows) > limit else None}
    if action == 'journal' and method == 'GET':
        try:
            if not isinstance(data, str) or len(data) > 256: raise ValueError()
            pairs = parse_qsl(data, keep_blank_values=True, strict_parsing=True, max_num_fields=5) if data else []
            args = dict(pairs)
            if len(args) != len(pairs) or set(args) - {'status', 'account', 'job', 'before', 'limit'}: raise ValueError()
            state = args.get('status')
            if state is not None and state not in ('queued', 'running', 'done', 'failed', 'uncertain'): raise ValueError()
            for key in ('account', 'job', 'before', 'limit'):
                if key in args and (not re.fullmatch(r'[1-9][0-9]{0,17}', args[key]) or int(args[key]) > 9223372036854775807): raise ValueError()
            limit = int(args.get('limit', '25'))
            if limit > 100: raise ValueError()
        except ValueError:
            return 400, {'error': 'Invalid journal query'}
        where, values = [], []
        for key, column in (('status', 'state'), ('account', 'account_id'), ('job', 'id'), ('before', 'id')):
            if key in args:
                where.append(column + (' < ?' if key == 'before' else ' = ?'))
                values.append(args[key] if key == 'status' else int(args[key]))
        sql = 'SELECT id,account_id,state,kind,journal_queued_at,journal_model FROM generation_jobs'
        if where: sql += ' WHERE ' + ' AND '.join(where)
        rows = db.execute(sql + ' ORDER BY id DESC LIMIT ?', (*values, limit + 1)).fetchall()
        items = [{'id':str(r['id']), 'accountId':str(r['account_id']) if r['account_id'] is not None else None, 'state':r['state'], 'kind':r['kind'],
                  'queuedAt':r['journal_queued_at'], 'model':r['journal_model']} for r in rows[:limit]]
        return 200, {'items':items, 'nextBefore':items[-1]['id'] if len(rows) > limit else None}
    if action != 'settings' or method not in ('GET', 'PUT'):
        return 404, {'error': 'Not found'}
    if method == 'GET':
        return 200, settings_dict(db)
    if not isinstance(data, dict) or set(data) != {'model', 'prompt', 'revision'}:
        return 400, {'error': 'Invalid settings'}
    model, prompt, rev = data['model'], data['prompt'], data['revision']
    if not valid_model(model) or not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 50000 or type(rev) is not int or not 0 <= rev < 2**63-1:
        return 400, {'error': 'Invalid settings'}
    if rev != load_settings(db)[2]:
        return 409, {'error': 'Revision conflict'}
    db.execute('INSERT OR REPLACE INTO admin_settings VALUES(1,?,?,?)', (model, prompt, rev + 1))
    return 200, {'model': model, 'prompt': prompt, 'revision': rev + 1}
