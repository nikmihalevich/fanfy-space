"""Bounded readiness probe for disposable backend test servers."""
import http.client
import json
from pathlib import Path
import time


def access_policy(directory, allowed_account_ids=(), public_story_ids=()):
    """Explicit disposable policy; callers choose accounts and published stories."""
    path = Path(directory) / 'access-policy.json'
    path.write_text(json.dumps({'version': 1,
                                'allowed_account_ids': list(allowed_account_ids),
                                'public_story_ids': list(public_story_ids)}))
    path.chmod(0o644)
    lock = Path(str(path) + '.lock')
    lock.touch(exist_ok=True)
    lock.chmod(0o644)
    return str(path)


def wait_ready(process, port, path='/fanfy/api/stories', timeout=10):
    deadline = time.monotonic() + timeout
    last_error = None
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise AssertionError(f'server exited before readiness: exit code {process.returncode}')
        conn = http.client.HTTPConnection('127.0.0.1', port, timeout=min(1, max(.01, deadline - time.monotonic())))
        try:
            conn.request('GET', path, headers={'X-Fanfy-Bridge': 'a' * 64})
            response = conn.getresponse()
            response.read()
            if response.status != 200:
                raise AssertionError(f'server readiness returned HTTP {response.status}')
            return
        except OSError as exc:
            last_error = exc
        finally:
            conn.close()
        time.sleep(min(.02, max(0, deadline - time.monotonic())))
    raise AssertionError(f'server did not become ready within {timeout}s: {last_error}')
