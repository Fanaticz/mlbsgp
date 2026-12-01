"""Write a JSON data file only when its content has really changed.

Every script in the daily refresh stamps its output with the time it ran, so
a run on a day with no new games still produced a new file, a new commit and
a new production deploy. write_json() below compares what is about to be
written with what is already on disk, ignoring the timestamp key(s), and
leaves the old file byte-for-byte alone when nothing else differs.
"""
from __future__ import annotations

import json
import os

# Top-level keys that only say when the file was built.
STAMP_KEYS = ("generated_at", "generated", "updated_at", "last_updated", "built")


def _without_stamps(obj, stamp_keys):
    if isinstance(obj, dict):
        return {k: v for k, v in obj.items() if k not in stamp_keys}
    return obj


def write_json(path, payload, stamp_keys=STAMP_KEYS, encoding="utf-8", **dump_kwargs) -> bool:
    """Write payload to path as JSON unless only its timestamp(s) changed.

    dump_kwargs go to json.dumps (indent, separators, sort_keys, ...), so each
    file keeps its own formatting. Returns True when the file was written and
    False when the existing file was kept.
    """
    path = os.fspath(path)
    text = json.dumps(payload, **dump_kwargs)
    try:
        with open(path, encoding=encoding) as f:
            old_text = f.read()
    except (OSError, UnicodeDecodeError):
        old_text = None
    if old_text is not None:
        if old_text == text:
            return False
        if stamp_keys and isinstance(payload, dict):
            try:
                old = _without_stamps(json.loads(old_text), stamp_keys)
            except ValueError:
                old = None
            # Compare as JSON text so tuples, int keys and NaN read the same
            # on both sides as they do in the file.
            if old is not None and (
                json.dumps(old, sort_keys=True)
                == json.dumps(_without_stamps(json.loads(text), stamp_keys), sort_keys=True)
            ):
                return False
    with open(path, "w", encoding=encoding) as f:
        f.write(text)
    return True
