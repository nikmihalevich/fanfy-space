"""Closed read-only stage: no account provisioning, OAuth, worker or provider."""
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ops" / "local-backend"))
import bootstrap as common

IDENTITY = "fanfy-stage-readonly-v1"


def prepare_database(server, data=common.DATA):
    return common.prepare_database(server, data, identity_kind=IDENTITY)


def access_policy(public):
    return {"version": 1, "allowed_account_ids": [], "public_story_ids": public}


def main():
    if sys.platform != "linux" or os.geteuid() != 0:
        raise RuntimeError("Use the dedicated stage Docker image")
    common.verify_snapshot()
    os.umask(0o077)
    os.environ.clear()
    os.environ.update({
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "LANG": "C.UTF-8",
        "PYTHONDONTWRITEBYTECODE": "1",
        "FANFY_DB": str(common.DATA / "db" / "fanfy.sqlite3"),
        "FANFY_ACCESS_POLICY": str(common.POLICY / "access.json"),
        "FANFY_SECURITY_POLICY": str(common.POLICY / "security.json"),
        "FANFY_GENERATION": "off",
        "FANFY_ORIGIN": "http://127.0.0.1:8765",
    })
    sys.path.insert(0, str(common.SNAPSHOT / "backend"))
    sys.path.insert(0, str(ROOT / "backend"))
    import server
    import security_limits
    if Path(server.__file__).resolve() != ROOT / "backend" / "server.py":
        raise RuntimeError("Unexpected API implementation")
    public = prepare_database(server)
    common.DATA.chmod(0o755)
    common.POLICY.mkdir(mode=0o755, parents=True, exist_ok=True)
    common.POLICY.chmod(0o755)
    common.write_policy(common.POLICY / "access.json", access_policy(public))
    common.write_policy(common.POLICY / "security.json", {
        **security_limits.DEFAULT_POLICY, "enabled": False,
    })
    lock = common.POLICY / "access.json.lock"
    lock.touch(mode=0o644)
    lock.chmod(0o644)
    store = common.DATA / "db"
    for path in store.iterdir():
        if path.is_symlink() or not path.is_file():
            raise RuntimeError("Unexpected stage database file")
        # Без CAP_FOWNER chmod допустим только до передачи файла UID API.
        os.chown(path, 0, 0)
        path.chmod(0o600)
        os.chown(path, common.UID, common.GID)
    os.chown(store, common.UID, common.GID)
    os.setgroups([])
    os.setgid(common.GID)
    os.setuid(common.UID)
    print("Stage API: synthetic catalog, no allowed accounts, generation off.", flush=True)
    server.BoundedHTTPServer(("0.0.0.0", 8765), server.Handler).serve_forever()


if __name__ == "__main__":
    main()
