"""Operator-only synthetic session provisioning; never an HTTP login route."""
from contextlib import contextmanager
import json
import os
import sys

import bootstrap


@contextmanager
def database_user():
    # SQLite sidecars must be created by the same UID as the running API.
    os.setegid(bootstrap.GID)
    os.seteuid(bootstrap.UID)
    try:
        yield
    finally:
        os.seteuid(0)
        os.setegid(0)


def provision(server, ledger, oidc, access, account, data=bootstrap.DATA, policy=bootstrap.POLICY):
    if account not in ("author", "other"):
        raise ValueError("Unknown synthetic account")
    marker = data / "identity.json"
    if marker.is_symlink() or not marker.is_file():
        raise RuntimeError("Recognized local database required")
    sub = "synthetic-local-" + account
    with access.policy_lock():
        # Concurrent operator commands must not replace each other's admission.
        identity = json.loads(marker.read_text(encoding="utf-8"))
        if identity.get("kind") != bootstrap.IDENTITY:
            raise RuntimeError("Recognized local database required")
        current = access.read_policy()
        with database_user(), server.connect() as db:
            # Do not initialize/reseed or migrate ownership from this tool.
            db.execute("SELECT kind FROM account_creation_requests LIMIT 0")
            aid = ledger.get_or_create(db, sub)
        identity["local_account_ids"] = sorted(set(identity.get("local_account_ids", [])) | {aid})
        temporary = marker.with_suffix(".tmp")
        temporary.write_text(json.dumps(identity), encoding="utf-8")
        temporary.chmod(0o600)
        temporary.replace(marker)
        bootstrap.write_policy(policy / "access.json", {
            **current, "allowed_account_ids": identity["local_account_ids"],
        })
        with database_user(), server.connect() as db:
            token = oidc.create_session(db, sub)
    return {"accountId": aid, "session": token}


def main():
    if sys.platform != "linux" or os.geteuid() != 0:
        raise RuntimeError("Use the dedicated local Docker image")
    bootstrap.verify_snapshot()
    os.environ.clear()
    os.environ.update({
        "FANFY_DB": "/data/db/fanfy.sqlite3", "FANFY_GENERATION": "off",
        "FANFY_ACCESS_POLICY": "/run/fanfy/access.json",
    })
    sys.path.insert(0, str(bootstrap.SNAPSHOT / "backend"))
    sys.path.insert(0, str(bootstrap.ROOT / "backend"))
    import server
    import credit_ledger
    import oidc
    import access_policy
    print(json.dumps(provision(server, credit_ledger, oidc, access_policy,
                               sys.argv[1] if len(sys.argv) == 2 else "author")))


if __name__ == "__main__":
    main()
