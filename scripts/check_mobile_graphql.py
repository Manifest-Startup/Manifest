#!/usr/bin/env python3
"""Validate every GraphQL operation in the Expo app against the backend schema.

The app keeps its operations in ``mobile/src/core/api/operations.ts`` as string
or template literals; fragments are top-level ``const`` strings spliced in with
``${name}``. This expands them and runs graphql-core validation, so a renamed
field or argument fails locally instead of on someone's phone.

    python3 scripts/check_mobile_graphql.py     # exit 1 on any invalid operation
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OPERATIONS_TS = ROOT / "mobile" / "src" / "core" / "api" / "operations.ts"

_LITERAL = re.compile(r"'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`", re.S)
_CONST = re.compile(r"^const (\w+) =\s*", re.M)
_INTERP = re.compile(r"\$\{(\w+)\}")


def extract(source: str) -> list[str]:
    fragments: dict[str, str] = {}
    for match in _CONST.finditer(source):
        literal = _LITERAL.match(source, match.end())
        if literal:
            fragments[match.group(1)] = literal.group(1) or literal.group(2) or ""

    def expand(text: str, depth: int = 0) -> str:
        if depth > 5:
            return text
        return _INTERP.sub(lambda m: expand(fragments.get(m.group(1), m.group(0)), depth + 1), text)

    operations = set()
    for match in _LITERAL.finditer(source):
        text = match.group(1) if match.group(1) is not None else match.group(2)
        if text and re.match(r"\s*(query|mutation)\s+\w+", text):
            operations.add(expand(text))
    return sorted(operations)


def main() -> int:
    sys.path.insert(0, str(ROOT / "backend"))
    import logging

    logging.disable(logging.CRITICAL)
    from app.graphql.schema import schema  # noqa: E402
    from graphql import build_schema, parse, validate  # noqa: E402

    graphql_schema = build_schema(schema.as_str())
    operations = extract(OPERATIONS_TS.read_text())
    failures = []
    for op in operations:
        try:
            errors = validate(graphql_schema, parse(op))
        except Exception as exc:  # syntax errors
            errors = [exc]
        if errors:
            name = re.match(r"\s*\w+\s+(\w+)", op)
            failures.append(f"{name.group(1) if name else op[:40]}: {errors[0]}")
    if failures:
        print("\n".join(failures))
        print(f"{len(failures)} of {len(operations)} mobile operations are invalid")
        return 1
    print(f"{len(operations)} mobile GraphQL operations valid")
    return 0


if __name__ == "__main__":
    sys.exit(main())
