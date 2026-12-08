# Source provenance and packaging boundaries

Snapshot of effective systemd configuration on 2026-12-06. This is a source copy, not a production backup or a ready-to-run copy of production services.

- Web and API source base: `/opt/fanfy-releases/catalog-summary-final-20261206`. The API runs that release's `backend/server.py` with the Python environment from the writer release.
- Writer source: `/opt/fanfy-releases/admin-manual-adjustments-stage-20261204/backend/hermes_worker.py`. Its entry point and the application modules it imports match the source-base versions byte for byte; the writer release's `server.py` differs, so it was **not** overlaid on the newer API. The base also contains newer catalog tests.
- Hermes Fanfy adapter: `/opt/fanfy-releases/admin-rbac-stage-20261203/backend/hermes_service_admin.py`. This entry point and its local imports `model_budget.py`, `model_selection.py`, `polza_service.py` and `prompt_policy.py` match the source-base versions byte for byte. No overlay was needed. The separately installed upstream Hermes runtime, private profile, interpreter and credentials are not included.
- Steppe font files and Figma-derived public image assets present in the web source were retained.

Excluded: production data and databases, secrets and environment files, private access policy, deployment-specific service and ingress configurations, operational rehearsal notes, virtual environments, node_modules, build products, caches, screenshots, test results, logs, git metadata and symlinks. `deploy/security-limits.example.json` is an example, not the live policy. Historical project documentation may describe production paths and is not local setup guidance.

A pattern-based secret scan found no private key, recognizable provider token, or real Google client credential patterns; matches for email were reserved example domains. This is not a guarantee of absence of all private data. Python sources were parsed for syntax and JSON files parsed, but no live AI/provider calls or production modifications were performed. Local operation and full tests are not established by these checks. The current writer imports the Unix-only `fcntl` module; native Windows compatibility needs separate work or a Linux environment such as WSL.
