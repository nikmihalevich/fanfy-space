"""Shared, strict security policy reader; never caches the kill switch.

Zero is supported for every limit and intentionally denies all matching work.
An absent environment variable permits conservative defaults for isolated tools;
an explicitly configured empty, missing or malformed path always fails closed.
Deployment sets FANFY_SECURITY_POLICY=/etc/fanfy-security-limits.json.
"""
import json
import os
from pathlib import Path

DEFAULT_POLICY = {
    'version': 1,
    'enabled': True,
    'global_calls_per_utc_day': 60,
    'account_calls_per_utc_day': 20,
    'job_calls': 8,
    'account_submissions_per_utc_hour': 12,
    'account_submissions_per_utc_day': 30,
    'global_submissions_per_utc_day': 120,
    'account_active_jobs': 1,
    'account_creations_per_utc_day': 10,
}


class PolicyError(RuntimeError):
    """Safe to report without policy contents or filesystem details."""


def validate_policy(policy):
    if (type(policy) is not dict or set(policy) != set(DEFAULT_POLICY)
            or type(policy['version']) is not int or policy['version'] != 1
            or type(policy['enabled']) is not bool
            or any(type(policy[k]) is not int or not 0 <= policy[k] <= 2**63 - 1
                   for k in DEFAULT_POLICY if k not in ('version', 'enabled'))):
        raise PolicyError('Security policy unavailable or invalid')
    return dict(policy)


def _unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise PolicyError('Security policy unavailable or invalid')
        result[key] = value
    return result


def read_policy():
    """Return a new validated dict, reading the SAME path at every boundary."""
    if 'FANFY_SECURITY_POLICY' not in os.environ:
        return dict(DEFAULT_POLICY)
    try:
        path = os.environ['FANFY_SECURITY_POLICY']
        if not path:
            raise ValueError()
        raw = Path(path).read_bytes()
        if len(raw) > 16384:
            raise ValueError()
        return validate_policy(json.loads(raw, object_pairs_hook=_unique))
    except (OSError, ValueError, UnicodeError, RecursionError):
        raise PolicyError('Security policy unavailable or invalid') from None
