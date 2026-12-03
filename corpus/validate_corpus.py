#!/usr/bin/env python3
"""Validate the DevSecOps Local Markdown corpus.

The validator uses only the Python standard library and checks every
Markdown file below the corpus root for:

* a frontmatter block delimited by ``---`` lines;
* the required keys ``id``, ``title``, ``source``, ``tags`` and ``updated``;
* a non-empty HTTP(S) source URL;
* a non-empty body;
* a filename stem that equals the document id;
* document ids that are unique across the corpus.

Run it from the repository root::

    python3 corpus/validate_corpus.py

Exit code 0 means the corpus is valid; 1 means at least one violation.
"""

from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

REQUIRED_FIELDS = ("id", "title", "source", "tags", "updated")


class FrontmatterError(ValueError):
    """Raised when a file has no usable frontmatter block."""


@dataclass(frozen=True)
class Document:
    """A parsed corpus document."""

    path: Path
    document_id: str
    title: str
    source: str
    tags: tuple[str, ...]
    updated: str
    body: str


@dataclass(frozen=True)
class Violation:
    """A single corpus rule violation."""

    path: str
    code: str
    message: str

    def __str__(self) -> str:
        return f"{self.path}: {self.code}: {self.message}"


def _unquote(value: str) -> str:
    if len(value) >= 2 and value[0] == value[-1] and value[0] in {'"', "'"}:
        return value[1:-1]
    return value


def _as_text(values: dict[str, object], key: str) -> str:
    value = values.get(key)
    return value.strip() if isinstance(value, str) else ""


def _as_tags(values: dict[str, object]) -> tuple[str, ...]:
    value = values.get("tags")
    if isinstance(value, list):
        return tuple(str(item).strip() for item in value if str(item).strip())
    if isinstance(value, str):
        return tuple(part.strip() for part in value.split(",") if part.strip())
    return ()


def parse_document(path: Path, text: str) -> Document:
    """Parse a document or raise :class:`FrontmatterError`.

    Only the small YAML subset used by the corpus is supported: scalar
    ``key: value`` pairs, inline ``[a, b]`` lists and block lists written
    as ``  - item``. This deliberately avoids a PyYAML dependency.
    """

    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    if not lines or lines[0].strip() != "---":
        raise FrontmatterError("missing opening frontmatter delimiter '---'")

    closing: int | None = None
    for index in range(1, len(lines)):
        if lines[index].strip() == "---":
            closing = index
            break
    if closing is None:
        raise FrontmatterError("missing closing frontmatter delimiter '---'")

    values: dict[str, object] = {}
    list_key: str | None = None
    for raw_line in lines[1:closing]:
        line = raw_line.rstrip()
        if not line.strip() or line.lstrip().startswith("#"):
            continue

        if line.startswith(("  - ", "- ")) and list_key is not None:
            item = _unquote(line.strip()[1:].strip())
            if item:
                existing = values.get(list_key)
                if isinstance(existing, list):
                    existing.append(item)
            continue

        if ":" not in line:
            raise FrontmatterError(f"invalid frontmatter line: {line!r}")

        key, raw_value = line.split(":", 1)
        key = key.strip()
        raw_value = raw_value.strip()
        if not key:
            raise FrontmatterError("empty frontmatter key")

        list_key = None
        if raw_value.startswith("[") and raw_value.endswith("]"):
            values[key] = [
                _unquote(part.strip())
                for part in raw_value[1:-1].split(",")
                if part.strip()
            ]
        elif raw_value == "":
            values[key] = []
            list_key = key
        else:
            values[key] = _unquote(raw_value)

    body = "\n".join(lines[closing + 1 :]).strip()
    return Document(
        path=path,
        document_id=_as_text(values, "id"),
        title=_as_text(values, "title"),
        source=_as_text(values, "source"),
        tags=_as_tags(values),
        updated=_as_text(values, "updated"),
        body=body,
    )


def _validate_source(source: str) -> str | None:
    parsed = urlparse(source)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return "source must be an absolute http(s) URL"
    return None


def _validate_document(
    document: Document,
    seen_ids: dict[str, Path],
) -> list[Violation]:
    violations: list[Violation] = []
    path = str(document.path)

    required = {
        "id": document.document_id,
        "title": document.title,
        "source": document.source,
        "updated": document.updated,
    }
    for field, value in required.items():
        if not value:
            violations.append(
                Violation(path, "missing_field", f"required field '{field}' is empty")
            )

    if not document.tags:
        violations.append(
            Violation(path, "missing_field", "required field 'tags' is empty")
        )

    if document.source:
        source_error = _validate_source(document.source)
        if source_error is not None:
            violations.append(Violation(path, "invalid_source", source_error))

    if document.updated:
        try:
            date.fromisoformat(document.updated)
        except ValueError:
            violations.append(
                Violation(
                    path,
                    "invalid_updated",
                    "updated must use the ISO 8601 YYYY-MM-DD form",
                )
            )

    if not document.body:
        violations.append(Violation(path, "empty_body", "document body is empty"))

    if document.document_id:
        previous = seen_ids.get(document.document_id)
        if previous is None:
            seen_ids[document.document_id] = document.path
        else:
            violations.append(
                Violation(
                    path,
                    "duplicate_id",
                    f"id '{document.document_id}' already used by {previous}",
                )
            )

        if document.path.stem != document.document_id:
            violations.append(
                Violation(
                    path,
                    "filename_mismatch",
                    f"filename stem '{document.path.stem}' does not match id "
                    f"'{document.document_id}'",
                )
            )

    return violations


def validate_corpus(root: Path) -> list[Violation]:
    """Validate every Markdown file below *root* and return violations."""

    root = Path(root)
    if not root.is_dir():
        return [Violation(str(root), "missing_root", "corpus root is not a directory")]

    violations: list[Violation] = []
    seen_ids: dict[str, Path] = {}
    for path in sorted(root.rglob("*.md")):
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8")
        try:
            document = parse_document(path, text)
        except FrontmatterError as error:
            violations.append(
                Violation(str(path), "missing_frontmatter", str(error))
            )
            continue
        violations.extend(_validate_document(document, seen_ids))
    return violations


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "root",
        nargs="?",
        default=str(Path(__file__).resolve().parent),
        help="corpus root directory (default: the script directory)",
    )
    args = parser.parse_args(argv)

    root = Path(args.root)
    violations = validate_corpus(root)
    documents = (
        [path for path in root.rglob("*.md") if path.is_file()]
        if root.is_dir()
        else []
    )

    for violation in violations:
        print(violation)
    print(f"Validated {len(documents)} documents; {len(violations)} violation(s).")
    return 1 if violations else 0


if __name__ == "__main__":
    sys.exit(main())
