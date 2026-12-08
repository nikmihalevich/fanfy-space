#!/usr/bin/env python3
"""Root operator: replace admission policy while preserving an admitted admin.

All role writers and policy writers must use the same policy path and stable
pre-provisioned POLICY.lock. Direct root edits bypass this advisory protocol.
"""
import argparse
import os
import sqlite3
import sys
import tempfile
from pathlib import Path
from urllib.parse import quote

import access_policy


def update(policy_path, db_path, input_path):
    if os.geteuid() != 0:
        raise ValueError('root required')
    if not os.path.isabs(policy_path) or not os.path.isabs(db_path):
        raise ValueError('absolute paths required')
    with open(input_path, 'rb') as source:
        raw = source.read(access_policy.MAX_POLICY_BYTES + 1)
    proposal = access_policy.parse_policy(raw)
    os.environ['FANFY_ACCESS_POLICY'] = policy_path
    with access_policy.policy_lock():
        access_policy.read_policy()
        db = sqlite3.connect('file:' + quote(db_path) + '?mode=rw', uri=True, timeout=10, isolation_level=None)
        try:
            db.execute('BEGIN IMMEDIATE')
            admitted = set(proposal['allowed_account_ids'])
            if not any(row[0] in admitted for row in db.execute("SELECT account_id FROM account_roles WHERE role='admin'")):
                raise ValueError('policy must retain an admitted administrator')
            parent = str(Path(policy_path).parent)
            fd, temp = tempfile.mkstemp(prefix='.fanfy-policy-', dir=parent)
            try:
                with os.fdopen(fd, 'wb') as output:
                    os.fchmod(output.fileno(), 0o644)
                    output.write(raw)
                    output.flush()
                    os.fsync(output.fileno())
                os.replace(temp, policy_path)
                dirfd = os.open(parent, os.O_RDONLY | os.O_DIRECTORY | os.O_CLOEXEC)
                try:
                    os.fsync(dirfd)
                finally:
                    os.close(dirfd)
            finally:
                if os.path.exists(temp):
                    os.unlink(temp)
            db.commit()
        finally:
            db.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--policy', required=True)
    parser.add_argument('--db', required=True)
    parser.add_argument('--input', required=True)
    args = parser.parse_args()
    try:
        update(args.policy, args.db, args.input)
    except (OSError, sqlite3.Error, ValueError, RecursionError, access_policy.AccessPolicyError) as exc:
        print('Policy update failed; check current policy before retry:', exc, file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
