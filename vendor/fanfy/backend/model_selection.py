"""Server-owned provider selection encoded in the snapshotted model ID."""
import re

_CODEX = re.compile(r'[A-Za-z0-9][A-Za-z0-9._-]{0,127}\Z')
_PART = r'[A-Za-z0-9][A-Za-z0-9._-]{0,127}'
_POLZA = re.compile(r'polza/(' + _PART + r'(?:/' + _PART + r')?)\Z')


def polza_model(value):
    if not isinstance(value, str) or len(value) > 256:
        return None
    match = _POLZA.fullmatch(value)
    return match.group(1) if match else None


def valid_model(value):
    return isinstance(value, str) and value != 'hermes-agent' and (
        _CODEX.fullmatch(value) is not None or polza_model(value) is not None)
