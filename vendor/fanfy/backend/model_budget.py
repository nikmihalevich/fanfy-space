"""Private provider-dispatch ledger. Claims are permanent, including uncertain sends.

FANFY_MODEL_LEDGER must be a separate private SQLite file, not FANFY_DB. Only
explicit initialization may create it: deletion/unavailability never resets caps.
"""
from contextlib import contextmanager, closing
from dataclasses import dataclass
from datetime import datetime, timezone
import os
from pathlib import Path
import sqlite3
import stat


class BudgetError(RuntimeError):
    """No account identities, credentials, payloads or paths in errors."""


@dataclass(frozen=True)
class Scope:
    job_id: int
    account_id: int
    call_index: int

    def __post_init__(self):
        if any(type(n) is not int or not 1 <= n <= 2**63 - 1
               for n in (self.job_id, self.account_id, self.call_index)):
            raise BudgetError('Provider scope missing or invalid')


SCOPE_HEADERS = ('X-Fanfy-Job', 'X-Fanfy-Account', 'X-Fanfy-Call')


def scope_headers(scope):
    if type(scope) is not Scope:
        raise BudgetError('Provider scope missing or invalid')
    return dict(zip(SCOPE_HEADERS, map(str, (scope.job_id, scope.account_id, scope.call_index))))


def parse_scope(headers):
    """Only call AFTER checking the local peer and service bearer authentication."""
    import re
    values = [headers.get(key, '') for key in SCOPE_HEADERS]
    if any(type(value) is not str or re.fullmatch(r'[1-9][0-9]{0,18}', value) is None
           for value in values):
        raise BudgetError('Provider scope missing or invalid')
    return Scope(*(int(value) for value in values))


def _path():
    value = os.environ.get('FANFY_MODEL_LEDGER', '/var/lib/fanfy-model-guard/provider.sqlite3')
    if not value:
        raise BudgetError('Provider ledger unavailable')
    path = Path(value).absolute()
    if os.environ.get('FANFY_DB') and path.resolve() == Path(os.environ['FANFY_DB']).resolve():
        raise BudgetError('Provider ledger must be separate')
    return path


def initialize_ledger():
    """Provision once explicitly; never clobber or silently repair an existing file."""
    path = _path()
    try:
        fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        os.close(fd)
        with closing(sqlite3.connect(path, isolation_level=None)) as db:
            db.execute('PRAGMA synchronous=FULL')
            db.execute('CREATE TABLE claims (job_id INTEGER NOT NULL, account_id INTEGER NOT NULL, '
                       'call_index INTEGER NOT NULL, utc_day TEXT NOT NULL, '
                       'PRIMARY KEY(job_id, call_index))')
            db.execute('CREATE INDEX claims_day ON claims(utc_day, account_id)')
            db.execute('PRAGMA user_version=1')
    except (OSError, sqlite3.Error):
        raise BudgetError('Provider ledger initialization failed') from None


@contextmanager
def _connection():
    db = None
    try:
        path = _path()
        st = path.lstat()
        parent = path.parent.stat()
        if (not stat.S_ISDIR(parent.st_mode) or parent.st_mode & 0o022
                or parent.st_mode & 0o700 != 0o700
                or not stat.S_ISREG(st.st_mode) or st.st_mode & 0o077
                or st.st_uid != os.geteuid() or not st.st_mode & 0o200):
            raise BudgetError('Provider ledger unavailable')
        db = sqlite3.connect(path.as_uri() + '?mode=rw', uri=True, timeout=10, isolation_level=None)
        db.execute('PRAGMA synchronous=FULL')
        columns = [(row[1], row[2], row[3], row[4], row[5])
                   for row in db.execute('PRAGMA table_info(claims)')]
        if (db.execute('PRAGMA user_version').fetchone()[0] != 1
                or db.execute('PRAGMA quick_check').fetchone()[0] != 'ok'
                or columns != [('job_id', 'INTEGER', 1, None, 1),
                               ('account_id', 'INTEGER', 1, None, 0),
                               ('call_index', 'INTEGER', 1, None, 2),
                               ('utc_day', 'TEXT', 1, None, 0)]):
            raise BudgetError('Provider ledger unavailable')
        yield db
    except (OSError, sqlite3.Error):
        raise BudgetError('Provider ledger unavailable') from None
    finally:
        if db is not None:
            db.close()


def reserve(scope):
    """Commit a unique claim BEFORE dispatch. Never roll it back after HTTP failure."""
    if type(scope) is not Scope:
        raise BudgetError('Provider scope missing or invalid')
    with _connection() as db:
        db.execute('BEGIN IMMEDIATE')
        # Read under the write lock, not when work entered the queue. The kill
        # switch and quotas share exactly the admission reader/path.
        from security_limits import read_policy, PolicyError
        try:
            policy = read_policy()
        except PolicyError:
            raise BudgetError('Provider security policy unavailable') from None
        if not policy['enabled']:
            raise BudgetError('Provider dispatch disabled')
        day = datetime.now(timezone.utc).date().isoformat()
        checks = [
            ('SELECT count(*) FROM claims WHERE utc_day=?', (day,), 'global_calls_per_utc_day'),
            ('SELECT count(*) FROM claims WHERE utc_day=? AND account_id=?',
             (day, scope.account_id), 'account_calls_per_utc_day'),
            ('SELECT count(*) FROM claims WHERE job_id=?', (scope.job_id,), 'job_calls'),
        ]
        if any(db.execute(sql, params).fetchone()[0] >= policy[limit]
               for sql, params, limit in checks):
            raise BudgetError('Provider dispatch budget exhausted')
        if db.execute('SELECT 1 FROM claims WHERE job_id=? AND account_id<>?',
                      (scope.job_id, scope.account_id)).fetchone():
            raise BudgetError('Provider scope missing or invalid')
        db.execute('INSERT INTO claims VALUES (?,?,?,?)',
                   (scope.job_id, scope.account_id, scope.call_index, day))
        db.commit()


def status():
    """Aggregate-only diagnostics, without account identifiers or request contents."""
    with _connection() as db:
        day = datetime.now(timezone.utc).date().isoformat()
        return {'total_claims': db.execute('SELECT count(*) FROM claims').fetchone()[0],
                'utc_day': day,
                'day_claims': db.execute('SELECT count(*) FROM claims WHERE utc_day=?', (day,)).fetchone()[0]}


def set_enabled(enabled):
    """Atomically replace policy only; never open, edit or reset the ledger.

    Use a root-owned policy directory in production. A stable adjacent lock file
    serializes operator toggles; readers see a whole old or whole new document.
    """
    import fcntl
    import json
    import tempfile
    from security_limits import read_policy, PolicyError
    if type(enabled) is not bool or not os.environ.get('FANFY_SECURITY_POLICY'):
        raise PolicyError('An explicit security policy is required')
    path = Path(os.environ['FANFY_SECURITY_POLICY']).absolute()
    name = None
    try:
        with open(str(path) + '.lock', 'a', opener=lambda p, f: os.open(p, f, 0o600)) as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            policy = read_policy()
            st = path.lstat()
            if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o022:
                raise PolicyError('Security policy unavailable or invalid')
            policy['enabled'] = enabled
            fd, name = tempfile.mkstemp(prefix='.security-policy-', dir=path.parent)
            with os.fdopen(fd, 'w') as stream:
                os.fchmod(stream.fileno(), stat.S_IMODE(st.st_mode))
                if os.geteuid() == 0:
                    os.fchown(stream.fileno(), st.st_uid, st.st_gid)
                stream.write(json.dumps(policy, indent=2) + '\n')
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(name, path)
            name = None
            directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
            # Verify the exact external target, not merely os.replace success.
            if read_policy() != policy:
                raise PolicyError('Security policy update not confirmed')
    except OSError:
        raise PolicyError('Security policy update failed') from None
    finally:
        if name is not None:
            os.unlink(name)


def main(argv=None):
    import argparse
    import json
    from security_limits import read_policy, PolicyError
    parser = argparse.ArgumentParser(description='Fanfy durable provider-send budget (no credentials or model calls).')
    parser.add_argument('command', choices=['status', 'enable', 'disable', 'init-ledger'],
                        help='status is aggregate-only; init-ledger provisions a NEW ledger once; '
                             'enable/disable atomically changes the explicit policy without resetting counts')
    args = parser.parse_args(argv)
    try:
        if args.command == 'init-ledger':
            initialize_ledger()
            print(json.dumps({'ledger': status()}))
        elif args.command in ('enable', 'disable'):
            set_enabled(args.command == 'enable')
            print(json.dumps({'enabled': read_policy()['enabled']}))
        else:
            print(json.dumps({'policy': read_policy(), 'ledger': status()}, sort_keys=True))
    except (BudgetError, PolicyError) as exc:
        parser.exit(1, str(exc) + '\n')


if __name__ == '__main__':
    main()
