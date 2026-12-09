"""Mounted QA driver: never included in a production image or used on real data."""
import http.client
import importlib.util
import json
import os
from pathlib import Path
import sys
import threading
import uuid

DATA = Path("/data")
os.environ.update({
    "FANFY_DB": str(DATA / "db/fanfy.sqlite3"),
    "FANFY_ACCESS_POLICY": "/run/fanfy/access.json",
    "FANFY_SECURITY_POLICY": "/run/fanfy/security.json",
    "FANFY_GENERATION": "off",
    "FANFY_ORIGIN": "http://127.0.0.1",
})
sys.path[:0] = ["/app/backend", "/app/vendor/fanfy/backend", "/app/ops/local-backend"]
import credit_ledger
import oidc
import security_limits
import server

spec = importlib.util.spec_from_file_location("stage_bootstrap", "/app/ops/stage/bootstrap.py")
stage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stage)
assert server.__file__ == "/app/backend/server.py"
assert DATA.joinpath("qa-isolated-volume").is_file(), "QA volume marker is required"
phase = sys.argv[1]
verify_only = phase == "post-bootstrap"
assert phase in ("previous", "candidate", "previous-on-updated-db", "post-bootstrap")
state_file = DATA / "qa-state.json"
state = json.loads(state_file.read_text()) if state_file.exists() else None
# prepare_database rejects an unknown nonempty volume; marker is outside /data.
if verify_only:
    assert state is not None
    public = state["public"]
else:
    DATA.joinpath("qa-isolated-volume").unlink()
    public = stage.prepare_database(server)
    DATA.joinpath("qa-isolated-volume").touch()
with server.connect() as db:
    if state is None:
        owner = credit_ledger.get_or_create(db, "synthetic-compat-owner")
        foreign = credit_ledger.get_or_create(db, "synthetic-compat-foreign")
        state = {
            "owner": owner, "foreign": foreign,
            "stories": [],
            "public": public,
        }
    for snapshot in state.get("rows", []):
        actual = db.execute(snapshot["query"], (snapshot["id"],)).fetchall()
        assert len(actual) == len(snapshot["rows"]), "Bootstrap/migration lost rows"
        for row, expected in zip(actual, snapshot["rows"]):
            assert all(row[key] == value for key, value in expected.items()), "Bootstrap/migration changed persisted data"
    for saved in state.get("rejectedSessions", []):
        row = db.execute("SELECT expires FROM oidc_sessions WHERE token_hash=?",
                         (oidc.digest(saved["token"]),)).fetchone()
        if saved["kind"] == "revoked":
            assert row is None, "Migration restored revoked session"
        else:
            assert row is None or row["expires"] <= saved["expires"], "Migration extended expired session"
    for token, expires in state.get("sessionExpiries", []):
        row = db.execute("SELECT expires FROM oidc_sessions WHERE token_hash=?",
                         (oidc.digest(token),)).fetchone()
        assert row is not None and row["expires"] == expires, "Migration changed session expiry"
    assert db.execute("SELECT id FROM credit_accounts WHERE google_sub=?",
                      ("synthetic-compat-owner",)).fetchone()[0] == state["owner"]
    before_balance = credit_ledger.balance(db, state["owner"])
    balances = [credit_ledger.balance(db, state[key]) for key in ("owner", "foreign")]
    if "balances" in state:
        assert balances == state["balances"], "Migration changed account balances"
    else:
        state["balances"] = balances
    private_fixture = {
        "story": dict(db.execute("SELECT * FROM stories WHERE id=4").fetchone()),
        "chapters": [dict(row) for row in db.execute(
            "SELECT * FROM chapters WHERE story_id=4 ORDER BY id")],
    }
    if "privateFixture" in state:
        assert all(private_fixture["story"].get(key) == value
                   for key, value in state["privateFixture"]["story"].items()), "Migration changed private fixture"
        assert len(private_fixture["chapters"]) == len(state["privateFixture"]["chapters"])
        for actual, expected in zip(private_fixture["chapters"], state["privateFixture"]["chapters"]):
            assert all(actual.get(key) == value for key, value in expected.items()), "Migration changed private chapter"
    else:
        state["privateFixture"] = private_fixture

Path("/run/fanfy").mkdir(exist_ok=True)
Path(os.environ["FANFY_ACCESS_POLICY"]).write_text(json.dumps({
    "version": 1, "allowed_account_ids": [state["owner"], state["foreign"]],
    "public_story_ids": public,
}))
Path(os.environ["FANFY_SECURITY_POLICY"]).write_text(json.dumps({
    **security_limits.DEFAULT_POLICY, "enabled": False,
}))
if "session" not in state:
    assert not verify_only
    with server.connect() as db:
        state["session"] = oidc.create_session(db, "synthetic-compat-owner")
        state["foreignSession"] = oidc.create_session(db, "synthetic-compat-foreign")

httpd = server.BoundedHTTPServer(("127.0.0.1", 0), server.Handler)
thread = threading.Thread(target=httpd.serve_forever, daemon=True)
thread.start()


def request(method, path, status, payload=None, token=None, revision=None):
    headers = {"Origin": server.ORIGIN, "Content-Type": "application/json"}
    if token is not None:
        headers["X-Fanfy-Session"] = token
    if revision is not None:
        headers["If-Match"] = str(revision)
    connection = http.client.HTTPConnection("127.0.0.1", httpd.server_port, timeout=10)
    try:
        connection.request(method, "/fanfy/api/" + path,
                           json.dumps(payload) if payload is not None else None, headers)
        response = connection.getresponse()
        raw = response.read()
        assert response.status == status, (method, path, response.status, status)
        assert response.getheader("Cache-Control") == "no-store"
        return json.loads(raw) if raw else None
    finally:
        connection.close()


try:
    request("GET", "account", 401)
    request("GET", "account", 401, token="unknown")
    request("GET", "account", 200, token=state["session"])
    for token in (None, state["session"], state["foreignSession"]):
        summaries = request("GET", "stories/summaries", 200, token=token)
        assert sorted(item["id"] for item in summaries) == sorted(public), "Private data leaked into catalog"
    for saved in state.get("rejectedSessions", []):
        request("GET", "account", 401, token=saved["token"])
    public_stories = [request("GET", f"stories/{sid}", 200) for sid in public]
    if "publicStories" in state:
        assert public_stories == state["publicStories"], "Migration changed public data"
    else:
        state["publicStories"] = public_stories
    request("GET", "stories/4", 404)
    request("GET", "stories/4", 404, token=state["foreignSession"])
    for saved in state["stories"]:
        sid = saved["id"]
        current = request("GET", f"stories/{sid}", 200, token=state["session"])
        for key in ("title", "revision", "chapters"):
            assert current[key] == saved[key], (phase, sid, key)
        if not verify_only:
            replay = request("POST", "stories", 200, saved["qaPayload"], state["session"])
            assert replay["id"] == sid
        request("GET", f"stories/{sid}", 404)
        request("GET", f"stories/{sid}", 404, token=state["foreignSession"])
        request("GET", f"account/stories/{sid}", 404, token=state["foreignSession"])
    if verify_only:
        print(json.dumps({"phase": phase, "result": "passed", "stories": len(state["stories"])}))
        sys.exit(0)
    metadata = {
        "title": phase, "language": "ru", "fandom": "", "world": "QA world",
        "characters": [], "tags": ["qa"], "favorite": False,
    }
    payload = {
        **metadata, "creationMode": "metadata", "requestId": str(uuid.uuid4()),
        "expectedAccountId": state["owner"],
    }
    request("POST", "stories", 401, payload)
    request("POST", "stories", 409, payload, state["foreignSession"])
    created = request("POST", "stories", 201, payload, state["session"])
    replay = request("POST", "stories", 200, payload, state["session"])
    assert created == replay
    sid = created["id"]
    with server.connect() as db:
        db.execute("INSERT INTO chapters(story_id,title,body,prompt) VALUES(?,?,?,?)",
                   (sid, "QA chapter", "Persistent body " + phase, "Private QA prompt"))
    request("PUT", f"stories/{sid}", 403, metadata, state["foreignSession"], 0)
    request("PUT", f"stories/{sid}", 401, metadata, revision=0)
    updated = request("PUT", f"stories/{sid}", 200,
                      {**metadata, "title": phase + " edited",
                       "expectedAccountId": state["owner"]}, state["session"], 0)
    request("PUT", f"stories/{sid}", 409, metadata, state["session"], 0)
    updated["qaPayload"] = payload
    state["stories"].append(updated)
    # Writes to old records must also survive upgrade/rollback, not only new inserts.
    for saved in state["stories"][:-1]:
        edited = request("PUT", f"stories/{saved['id']}", 200,
                         {**metadata, "title": saved["title"] + " / " + phase,
                          "expectedAccountId": state["owner"]},
                         state["session"], saved["revision"])
        saved.update(edited)
    with server.connect() as db:
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        for saved in state["stories"]:
            assert db.execute("SELECT account_id FROM story_account_owners WHERE story_id=?",
                              (saved["id"],)).fetchone()[0] == state["owner"]
            assert db.execute("SELECT prompt FROM chapters WHERE story_id=?",
                              (saved["id"],)).fetchone()[0] == "Private QA prompt"
        assert credit_ledger.balance(db, state["owner"]) == before_balance
        assert db.execute("SELECT count(*) FROM generation_jobs").fetchone()[0] == 0
        assert db.execute("SELECT count(*) FROM credit_reservations").fetchone()[0] == 0
        revoked = oidc.create_session(db, "synthetic-compat-owner")
        oidc.logout(db, revoked)
        expired = oidc.create_session(db, "synthetic-compat-owner")
        db.execute("UPDATE oidc_sessions SET expires=0 WHERE token_hash=?", (oidc.digest(expired),))
        state.setdefault("rejectedSessions", []).extend([
            {"token": revoked, "kind": "revoked"},
            {"token": expired, "kind": "expired", "expires": 0},
        ])
        state["sessionExpiries"] = [
            [state[key], db.execute("SELECT expires FROM oidc_sessions WHERE token_hash=?",
                                   (oidc.digest(state[key]),)).fetchone()["expires"]]
            for key in ("session", "foreignSession")
        ]
        state["rows"] = []
        for saved in state["stories"]:
            for query in (
                "SELECT * FROM stories WHERE id=?",
                "SELECT * FROM chapters WHERE story_id=? ORDER BY id",
                "SELECT * FROM story_account_owners WHERE story_id=? ORDER BY account_id",
            ):
                state["rows"].append({
                    "query": query, "id": saved["id"],
                    "rows": [dict(row) for row in db.execute(query, (saved["id"],))],
                })
    request("GET", "account", 401, token=expired)
    request("GET", "account", 401, token=revoked)
    # Denied/expired sessions remain denied with the real access policy and OIDC.
    denied = json.loads(Path(os.environ["FANFY_ACCESS_POLICY"]).read_text())
    denied["allowed_account_ids"] = [state["foreign"]]
    Path(os.environ["FANFY_ACCESS_POLICY"]).write_text(json.dumps(denied))
    request("GET", "account", 401, token=state["session"])
    state_file.write_text(json.dumps(state))
    print(json.dumps({"phase": phase, "result": "passed", "stories": len(state["stories"])}))
finally:
    httpd.shutdown()
    httpd.server_close()
    thread.join()
