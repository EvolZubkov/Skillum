"""A small JSON Schema checker for the tests: the keywords ``recording.schema.json`` uses.

Supported: ``type`` (also a list), ``const``, ``enum``, ``required``, ``properties``,
``additionalProperties: false``, ``items``, ``minimum``, ``oneOf`` and local ``$ref`` to
``#/$defs/...``. Anything else in the schema is a test failure, so the schema cannot grow
a keyword this checker silently ignores.

Module: tests.schema_check
"""

from __future__ import annotations

import json
import os
from typing import Any, Dict, List

SCHEMA_PATH = os.path.join(
    os.path.dirname(__file__), "..", "..", "..", "docs", "specs", "sim-scenario", "recording.schema.json"
)

KNOWN = {"$schema", "$id", "title", "description", "$defs", "type", "const", "enum", "required",
         "properties", "additionalProperties", "items", "minimum", "oneOf", "$ref"}

TYPES = {
    "object": lambda v: isinstance(v, dict),
    "array": lambda v: isinstance(v, list),
    "string": lambda v: isinstance(v, str),
    "integer": lambda v: isinstance(v, int) and not isinstance(v, bool),
    "number": lambda v: isinstance(v, (int, float)) and not isinstance(v, bool),
    "boolean": lambda v: isinstance(v, bool),
    "null": lambda v: v is None,
}


def load_schema() -> Dict[str, Any]:
    """Read ``recording.schema.json``."""
    with open(SCHEMA_PATH, encoding="utf-8") as stream:
        return json.load(stream)


def errors(value: Any, schema: Dict[str, Any], root: Dict[str, Any], path: str = "$") -> List[str]:
    """Return the list of violations of ``schema`` by ``value``; empty means valid.

    Args:
        value: The instance.
        schema: The (sub)schema.
        root: The whole schema, for ``$ref``.
        path: Where the instance sits, for messages.
    """
    unknown = set(schema) - KNOWN
    if unknown:
        return ["%s: schema uses unsupported keywords %s" % (path, sorted(unknown))]
    if "$ref" in schema:
        target: Any = root
        for part in schema["$ref"].lstrip("#/").split("/"):
            target = target[part]
        return errors(value, target, root, path)
    found: List[str] = []
    if "type" in schema:
        kinds = schema["type"] if isinstance(schema["type"], list) else [schema["type"]]
        if not any(TYPES[k](value) for k in kinds):
            return ["%s: expected %s, got %r" % (path, "/".join(kinds), value)]
    if "const" in schema and value != schema["const"]:
        found.append("%s: expected %r" % (path, schema["const"]))
    if "enum" in schema and value not in schema["enum"]:
        found.append("%s: %r not in %r" % (path, value, schema["enum"]))
    if "minimum" in schema and isinstance(value, (int, float)) and value < schema["minimum"]:
        found.append("%s: %r below %r" % (path, value, schema["minimum"]))
    if "oneOf" in schema:
        matches = [s for s in schema["oneOf"] if not errors(value, s, root, path)]
        if len(matches) != 1:
            found.append("%s: matches %d of oneOf" % (path, len(matches)))
    if isinstance(value, dict):
        for key in schema.get("required", []):
            if key not in value:
                found.append("%s: missing %s" % (path, key))
        props = schema.get("properties", {})
        for key, item in value.items():
            if key in props:
                found.extend(errors(item, props[key], root, "%s.%s" % (path, key)))
            elif schema.get("additionalProperties") is False:
                found.append("%s: unexpected %s" % (path, key))
    if isinstance(value, list) and "items" in schema:
        for i, item in enumerate(value):
            found.extend(errors(item, schema["items"], root, "%s[%d]" % (path, i)))
    return found
