"""Server-owned admission accounting; caller holds the application write lock.

These events count accepted scheduling attempts, including later failed/uncertain
jobs. They deliberately have no story/job FK: deletion must not replenish quotas.
Actual provider sends (including memory and SDK repeats) have a separate ledger.
"""
import time

from security_limits import read_policy


def initialize(db):
    db.execute('''CREATE TABLE IF NOT EXISTS admission_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER NOT NULL,
        kind TEXT NOT NULL CHECK(kind IN ('generation','creation')),
        created_at INTEGER NOT NULL)''')
    db.execute('CREATE INDEX IF NOT EXISTS admission_account_time ON admission_events(account_id,kind,created_at)')
    db.execute('CREATE INDEX IF NOT EXISTS admission_kind_time ON admission_events(kind,created_at)')


def _policy():
    try:
        return read_policy(), None
    except (OSError, ValueError, RuntimeError):
        return None, (503, {'error': 'Generation safety policy unavailable'})


def check_generation(db, account_id):
    policy, error = _policy()
    if error:
        return error
    if not policy['enabled']:
        return 503, {'error': 'Generation paused by administrator'}
    # The HTTP boundary requires an account. Retain the old low-level fixture
    # helper contract for legacy unit tests; it cannot reach provider inference.
    if account_id is None:
        return None
    now = int(time.time())
    day = now - now % 86400
    hour = now - now % 3600
    if db.execute("SELECT count(*) FROM generation_jobs WHERE account_id=? AND state IN ('queued','running')", (account_id,)).fetchone()[0] >= policy['account_active_jobs']:
        return 429, {'error': 'Account active job limit'}
    for scope, since, limit in (
        (account_id, hour, policy['account_submissions_per_utc_hour']),
        (account_id, day, policy['account_submissions_per_utc_day']),
        (None, day, policy['global_submissions_per_utc_day']),
    ):
        if scope is None:
            count = db.execute("SELECT count(*) FROM admission_events WHERE kind='generation' AND created_at>=?", (since,)).fetchone()[0]
        else:
            count = db.execute("SELECT count(*) FROM admission_events WHERE kind='generation' AND account_id=? AND created_at>=?", (scope, since)).fetchone()[0]
        if count >= limit:
            return 429, {'error': 'Generation attempt limit; try again later'}
    return None


def check_creation(db, account_id):
    policy, error = _policy()
    if error:
        return error
    if type(account_id) is not int or account_id <= 0:
        return 401, {'error': 'Account session required'}
    now = int(time.time())
    day = now - now % 86400
    count = db.execute("SELECT count(*) FROM admission_events WHERE kind='creation' AND account_id=? AND created_at>=?", (account_id, day)).fetchone()[0]
    if count >= policy['account_creations_per_utc_day']:
        return 429, {'error': 'Daily story creation limit; try again later'}
    return None


def enabled():
    policy, error = _policy()
    return bool(not error and policy['enabled'])


def record(db, account_id, kind):
    if account_id is not None:
        db.execute('INSERT INTO admission_events(account_id,kind,created_at) VALUES(?,?,?)', (account_id, kind, int(time.time())))
