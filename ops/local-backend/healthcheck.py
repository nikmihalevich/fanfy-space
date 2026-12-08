"""Checks the real read API without credentials or external network access."""
import json
from urllib.request import ProxyHandler, build_opener

with build_opener(ProxyHandler({})).open(
    "http://127.0.0.1:8765/fanfy/api/stories/summaries", timeout=2
) as response:
    if response.status != 200 or not isinstance(json.load(response), list):
        raise SystemExit(1)
