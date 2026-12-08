"""Versioned story-memory data, not trusted model instructions.

Shape/provenance validation does not establish truth or semantic safety of text.
"""
import json

CATEGORIES = ('facts', 'events', 'relationships', 'secrets', 'unresolved_threads')
MAX_CHARS = 12000
MAX_TEXT_CHARS = 1000
MAX_CATEGORY_ITEMS = 40
MAX_ITEMS = 100
MAX_CHAPTER_IDS = 64


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('Duplicate memory field')
        result[key] = value
    return result


def is_legacy(format_version):
    """Use explicit trusted metadata, never infer a format from story text."""
    if type(format_version) is not int or format_version not in (0, 1):
        raise ValueError('Unknown memory format version')
    return format_version == 0


def canonicalize(raw, allowed_chapter_ids):
    """Validate exact v1 shape and source IDs, then return deterministic JSON.

    Callers supply only actual source chapter IDs already covered by this update,
    never IDs requested by the model. Text is preserved verbatim and untrusted.
    """
    if not isinstance(raw, str) or not raw or len(raw) > MAX_CHARS:
        raise ValueError('Invalid memory size or type')
    allowed = set(allowed_chapter_ids)
    if any(type(cid) is not int or cid <= 0 for cid in allowed):
        raise ValueError('Invalid memory source context')
    value = json.loads(raw, object_pairs_hook=_unique_object)
    if (not isinstance(value, dict) or set(value) != {'version', *CATEGORIES}
            or type(value['version']) is not int or value['version'] != 1):
        raise ValueError('Invalid memory schema')
    count = 0
    for category in CATEGORIES:
        entries = value[category]
        if not isinstance(entries, list) or len(entries) > MAX_CATEGORY_ITEMS:
            raise ValueError('Invalid memory category')
        count += len(entries)
        for entry in entries:
            if not isinstance(entry, dict) or set(entry) != {'text', 'chapter_ids'}:
                raise ValueError('Invalid memory entry')
            text, ids = entry['text'], entry['chapter_ids']
            if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT_CHARS:
                raise ValueError('Invalid memory text')
            text.encode('utf-8')
            if (not isinstance(ids, list) or not 1 <= len(ids) <= MAX_CHAPTER_IDS
                    or any(type(cid) is not int or cid <= 0 or cid not in allowed for cid in ids)
                    or len(set(ids)) != len(ids)):
                raise ValueError('Invalid memory provenance')
    if count > MAX_ITEMS:
        raise ValueError('Too many memory entries')
    canonical = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    if len(canonical) > MAX_CHARS:
        raise ValueError('Oversized canonical memory')
    return canonical
