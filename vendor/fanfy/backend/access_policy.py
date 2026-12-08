"""Fail-closed, server-owned access configuration; never accepts client IDs."""
import json
import os
import stat
import fcntl
from contextlib import contextmanager


@contextmanager
def policy_lock():
    """Lock a separately provisioned, stable inode; never replace the lock file."""
    path = os.environ.get('FANFY_ACCESS_POLICY')
    if not path or not os.path.isabs(path):
        raise AccessPolicyError('Access policy lock unavailable')
    try:
        directory = os.stat(os.path.dirname(path), follow_symlinks=False)
        if not stat.S_ISDIR(directory.st_mode) or directory.st_uid != 0 or directory.st_mode & 0o022:
            raise ValueError('Unsafe lock directory')
        fd = os.open(path + '.lock', os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_NONBLOCK)
    except (OSError, ValueError) as exc:
        raise AccessPolicyError('Access policy lock unavailable') from exc
    with os.fdopen(fd, 'rb') as lock:
        try:
            info = os.fstat(lock.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o644 or info.st_nlink != 1:
                raise ValueError('Unsafe lock')
            fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        except (OSError, ValueError) as exc:
            raise AccessPolicyError('Access policy lock unavailable') from exc
        yield

MAX_POLICY_BYTES = 64 * 1024


class AccessPolicyError(RuntimeError):
    """The operator's access policy is unavailable or invalid."""


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('Duplicate policy key')
        result[key] = value
    return result


def parse_policy(raw):
    if len(raw) > MAX_POLICY_BYTES:
        raise ValueError('Policy too large')
    policy = json.loads(raw.decode('utf-8'), object_pairs_hook=_unique_object)
    if type(policy) is not dict or set(policy) != {'version', 'allowed_account_ids', 'public_story_ids'}:
        raise ValueError('Invalid policy fields')
    if type(policy['version']) is not int or policy['version'] != 1:
        raise ValueError('Invalid policy version')
    for field in ('allowed_account_ids', 'public_story_ids'):
        ids = policy[field]
        if type(ids) is not list or any(type(value) is not int or value <= 0 for value in ids):
            raise ValueError('Invalid policy IDs')
        if len(set(ids)) != len(ids):
            raise ValueError('Duplicate policy IDs')
    return policy


def read_policy():
    """Read the explicitly configured policy afresh for each authorization."""
    path = os.environ.get('FANFY_ACCESS_POLICY')
    if not path:
        raise AccessPolicyError('Access policy unavailable')
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC)
        with os.fdopen(fd, 'rb') as source:
            info = os.fstat(source.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_uid != 0 or stat.S_IMODE(info.st_mode) != 0o644:
                raise ValueError('Unsafe policy file')
            if info.st_size > MAX_POLICY_BYTES:
                raise ValueError('Policy too large')
            raw = source.read(MAX_POLICY_BYTES + 1)
        return parse_policy(raw)
    except (OSError, ValueError, RecursionError) as exc:
        raise AccessPolicyError('Access policy unavailable') from exc


def account_allowed(db, google_sub):
    """Authorize an already verified subject by its existing local account ID."""
    policy = read_policy()
    if type(google_sub) is not str or not 1 <= len(google_sub) <= 255:
        return False
    row = db.execute('SELECT id FROM credit_accounts WHERE google_sub=?', (google_sub,)).fetchone()
    return row is not None and row[0] in policy['allowed_account_ids']
