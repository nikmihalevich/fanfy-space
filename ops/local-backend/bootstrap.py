"""Local-only environment; account API uses verified snapshot dependencies."""
import hashlib
import json
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
SNAPSHOT = ROOT / "vendor" / "fanfy"
DATA = Path("/data")
POLICY = Path("/run/fanfy")
UID = GID = 10001
IDENTITY = "fanfy-local-readonly-v1"


def verify_snapshot(root=SNAPSHOT):
    manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    expected = manifest["files"]
    actual = set()
    for path in root.rglob("*"):
        if path.is_symlink():
            raise RuntimeError("Backend snapshot contains a symlink")
        if path.is_file() and path != root / "manifest.json":
            relative = path.relative_to(root).as_posix()
            actual.add(relative)
            if hashlib.sha256(path.read_bytes()).hexdigest() != expected.get(relative):
                raise RuntimeError("Backend snapshot verification failed: " + relative)
    if actual != set(expected):
        raise RuntimeError("Backend snapshot file list changed")


def prepare_database(server, data=DATA, *, identity_kind=IDENTITY):
    marker = data / "identity.json"
    database = data / "db" / "fanfy.sqlite3"
    if data.is_symlink():
        raise RuntimeError("Local data directory must not be a symlink")
    data.mkdir(mode=0o755, parents=True, exist_ok=True)
    if marker.is_file() and not marker.is_symlink():
        identity = json.loads(marker.read_text(encoding="utf-8"))
        if (identity.get("kind") != identity_kind
                or not isinstance(identity.get("public_story_ids"), list)
                or not database.is_file() or database.is_symlink()):
            raise RuntimeError("Not a recognized local database; refusing to alter it")
        # Only the runtime's idempotent schema initialization, never reseeding.
        server.initialize()
        return identity["public_story_ids"]
    if any(data.iterdir()):
        raise RuntimeError("Unknown or incomplete data volume; use an explicit local reset")

    database.parent.mkdir(mode=0o700)
    server.initialize()
    fixtures = json.loads(Path(__file__).with_name("fixtures.json").read_text(encoding="utf-8"))
    public = []
    with server.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        try:
            for fixture in fixtures:
                values = server.metadata(fixture, complete=True)
                cursor = db.execute(
                    "INSERT INTO stories(title,language,fandom,world,characters,tags,favorite) "
                    "VALUES (?,?,?,?,?,?,?)", values,
                )
                story_id = cursor.lastrowid
                if fixture["public"]:
                    public.append(story_id)
                for chapter in fixture["chapters"]:
                    values = server.chapter({**chapter, "prompt": "LOCAL_PRIVATE_INSTRUCTION"})
                    db.execute(
                        "INSERT INTO chapters(story_id,title,body,prompt) VALUES (?,?,?,?)",
                        (story_id, *values),
                    )
            db.commit()
        except BaseException:
            db.rollback()
            raise
    marker.write_text(json.dumps({"kind": identity_kind, "public_story_ids": public}), encoding="utf-8")
    marker.chmod(0o600)
    return public


def write_policy(path, value):
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value), encoding="utf-8")
    temporary.chmod(0o644)
    temporary.replace(path)


def local_account_ids(server, data=DATA):
    identity = json.loads((data / "identity.json").read_text(encoding="utf-8"))
    accounts = identity.get("local_account_ids", [])
    if not isinstance(accounts, list) or any(type(a) is not int or a <= 0 for a in accounts):
        raise RuntimeError("Invalid local account list")
    with server.connect() as db:
        known = {row["id"] for row in db.execute(
            "SELECT id FROM credit_accounts WHERE google_sub IN ('synthetic-local-author','synthetic-local-other')")}
    if not set(accounts) <= known:
        raise RuntimeError("Unknown synthetic account")
    return accounts


def main():
    if sys.platform != "linux" or os.geteuid() != 0:
        raise RuntimeError("Use the dedicated local Docker image")
    verify_snapshot()
    os.umask(0o077)
    # No inherited OAuth/provider credentials or arbitrary production paths.
    os.environ.clear()
    os.environ.update({
        "PATH": "/usr/local/bin:/usr/bin:/bin",
        "LANG": "C.UTF-8",
        "PYTHONDONTWRITEBYTECODE": "1",
        "FANFY_DB": str(DATA / "db" / "fanfy.sqlite3"),
        "FANFY_ACCESS_POLICY": str(POLICY / "access.json"),
        "FANFY_SECURITY_POLICY": str(POLICY / "security.json"),
        "FANFY_GENERATION": "off",
        "FANFY_ORIGIN": "http://127.0.0.1:8765",
    })
    sys.path.insert(0, str(SNAPSHOT / "backend"))
    sys.path.insert(0, str(ROOT / "backend"))
    import server
    import security_limits
    if Path(server.__file__).resolve() != ROOT / "backend" / "server.py":
        raise RuntimeError("Unexpected API implementation")

    public = prepare_database(server)
    DATA.chmod(0o755)
    POLICY.mkdir(mode=0o755, parents=True, exist_ok=True)
    POLICY.chmod(0o755)
    write_policy(POLICY / "access.json", {
        "version": 1, "allowed_account_ids": local_account_ids(server), "public_story_ids": public,
    })
    write_policy(POLICY / "security.json", {**security_limits.DEFAULT_POLICY, "enabled": False})
    (POLICY / "access.json.lock").touch(mode=0o644)
    (POLICY / "access.json.lock").chmod(0o644)
    store = DATA / "db"
    for path in store.iterdir():
        if path.is_symlink() or not path.is_file():
            raise RuntimeError("Unexpected local database file")
        os.chown(path, 0, 0)
        path.chmod(0o600)
        os.chown(path, UID, GID)
    os.chown(store, UID, GID)
    os.setgroups([])
    os.setgid(GID)
    os.setuid(UID)
    print("Local Fanfy API: generation off, synthetic public stories only.", flush=True)
    # Rights belong to the runtime API, never to launcher patches.
    server.BoundedHTTPServer(("0.0.0.0", 8765), server.Handler).serve_forever()


if __name__ == "__main__":
    main()
