"""Account-owned stories; legacy browser credentials are never authorization."""
import hashlib
import json
import re


def initialize(db):
    db.execute("SAVEPOINT ownership_initialize")
    try:
        statements = (
            """CREATE TABLE IF NOT EXISTS story_account_owners (
                story_id INTEGER PRIMARY KEY REFERENCES stories(id) ON DELETE CASCADE,
                account_id INTEGER NOT NULL REFERENCES credit_accounts(id))""",
            "CREATE INDEX IF NOT EXISTS story_account_owners_account ON story_account_owners(account_id,story_id)",
            """CREATE TABLE IF NOT EXISTS account_creation_requests (
                account_id INTEGER NOT NULL REFERENCES credit_accounts(id),
                request_id TEXT NOT NULL, payload_hash TEXT NOT NULL,
                story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
                prompt TEXT NOT NULL, PRIMARY KEY(account_id,request_id))""",
            """CREATE TABLE IF NOT EXISTS ownership_migration_audit (
                story_id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL,
                expected_state TEXT NOT NULL, reason TEXT NOT NULL,
                created_at INTEGER NOT NULL DEFAULT (unixepoch()))""",
        )
        for statement in statements:
            db.execute(statement)
        if "kind" not in {row["name"] for row in db.execute("PRAGMA table_info(account_creation_requests)")}:
            db.execute("ALTER TABLE account_creation_requests ADD COLUMN kind TEXT NOT NULL DEFAULT 'initial'")
        # Old account_stories links may predate a browser transfer. Do not adopt them.
        db.execute("RELEASE SAVEPOINT ownership_initialize")
    except BaseException:
        db.execute("ROLLBACK TO SAVEPOINT ownership_initialize")
        db.execute("RELEASE SAVEPOINT ownership_initialize")
        raise


def owns(db, sid, account):
    return type(account) is int and bool(db.execute(
        "SELECT 1 FROM story_account_owners WHERE story_id=? AND account_id=?",
        (sid, account),
    ).fetchone())


def table_exists(db, name):
    return bool(db.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,),
    ).fetchone())


def legacy_request_exists(db, request_id):
    return table_exists(db, "story_creation_requests") and bool(db.execute(
        "SELECT 1 FROM story_creation_requests WHERE request_id=?", (request_id,),
    ).fetchone())


def insert_history(db, table, values):
    """Keep old NOT NULL archive columns writable without using them as rights."""
    if table not in ("generation_candidates", "generation_successes"):
        raise ValueError("Unsupported history table")
    columns = {row["name"] for row in db.execute("PRAGMA table_info(" + table + ")")}
    if "owner_hash" in columns:
        values = {**values, "owner_hash": ""}
    names = ",".join(values)
    placeholders = ",".join("?" for _ in values)
    db.execute(f"INSERT INTO {table}({names}) VALUES({placeholders})", tuple(values.values()))


def legacy_state(db, sid):
    story = db.execute("SELECT * FROM stories WHERE id=?", (sid,)).fetchone()
    if story is None:
        raise ValueError("Story missing")
    state = {"story": dict(story)}
    for table, field in (
        ("chapters", "story_id"), ("account_stories", "story_id"),
        ("story_owners", "story_id"), ("story_transfers", "story_id"),
        ("story_creation_requests", "story_id"), ("generation_jobs", "story_id"),
        ("generation_candidates", "story_id"),
    ):
        state[table] = ([dict(row) for row in db.execute(
            f"SELECT * FROM {table} WHERE {field}=? ORDER BY rowid", (sid,),
        )] if table_exists(db, table) else [])
    raw = json.dumps(state, sort_keys=True, ensure_ascii=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode()).hexdigest()


def migration_plan(db):
    result = []
    for story in db.execute("""SELECT id,revision FROM stories
            WHERE NOT EXISTS (SELECT 1 FROM story_account_owners WHERE story_id=stories.id)
            ORDER BY id"""):
        linked = (db.execute("SELECT account_id FROM account_stories WHERE story_id=?",
                             (story["id"],)).fetchone()
                  if table_exists(db, "account_stories") else None)
        result.append({
            "storyId": story["id"], "revision": story["revision"],
            "linkedAccountId": linked["account_id"] if linked else None,
            "expectedState": legacy_state(db, story["id"]),
        })
    return result


def apply_assignments(db, assignments, reason):
    """Offline operator action, never an HTTP claim-own-story endpoint."""
    if db.in_transaction:
        raise ValueError("Migration needs its own transaction")
    if not isinstance(reason, str) or not reason.strip() or len(reason) > 500:
        raise ValueError("Migration reason required")
    if not isinstance(assignments, list) or not assignments:
        raise ValueError("Explicit assignments required")
    db.execute("BEGIN IMMEDIATE")
    try:
        seen = set()
        for item in assignments:
            if not isinstance(item, dict) or set(item) != {"storyId", "accountId", "expectedState"}:
                raise ValueError("Invalid assignment")
            sid, account, expected = item["storyId"], item["accountId"], item["expectedState"]
            if (type(sid) is not int or sid <= 0 or sid in seen
                    or type(account) is not int or account <= 0
                    or not isinstance(expected, str) or not re.fullmatch(r"[0-9a-f]{64}", expected)):
                raise ValueError("Invalid assignment")
            seen.add(sid)
            if db.execute("SELECT 1 FROM story_account_owners WHERE story_id=?", (sid,)).fetchone():
                raise ValueError("Story already has an account owner")
            if not db.execute("SELECT 1 FROM credit_accounts WHERE id=?", (account,)).fetchone():
                raise ValueError("Account missing")
            if db.execute("""SELECT 1 FROM generation_jobs WHERE story_id=?
                    AND state IN ('queued','running')""", (sid,)).fetchone():
                raise ValueError("Stop and reconcile active jobs before migration")
            if legacy_state(db, sid) != expected:
                raise ValueError("Legacy state changed; review a new plan")
            db.execute("INSERT INTO story_account_owners VALUES(?,?)", (sid, account))
            db.execute("""INSERT INTO ownership_migration_audit
                (story_id,account_id,expected_state,reason) VALUES(?,?,?,?)""",
                       (sid, account, expected, reason))
        db.commit()
    except BaseException:
        db.rollback()
        raise
