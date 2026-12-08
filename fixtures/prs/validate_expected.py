#!/usr/bin/env python3
"""Validate the golden-set expectations in ``fixtures/prs/expected.json``.

The validator uses only the Python standard library. It checks:

* the JSON structure (version, line-numbering mode, hold-out partition,
  ten PR entries, defect fields);
* that the hold-out partition names two or three known PRs, without
  duplicates, and that every other PR belongs to the training partition;
* that the ten expected PR ids ``PR-001`` to ``PR-010`` are present exactly
  once;
* the seeded defect counts: three already exist in PR-001 and two were
  seeded in each of PR-002 to PR-010, for twenty-one total;
* unique defect ids and allowed severity values;
* that every defect rule id exists in the corpus frontmatter;
* that every defect file appears in its PR diff and that the line number
  points to an added line in the new-file numbering.

Line numbers use the post-image (new file) numbering, so a finding can be
anchored to the code a reviewer sees after applying the patch.

Run it from the repository root::

    python3 fixtures/prs/validate_expected.py

Exit code 0 means the expectations are valid; 1 means at least one violation.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

EXPECTED_VERSION = 2
EXPECTED_PRS = tuple(f"PR-{index:03d}" for index in range(1, 11))
EXPECTED_HOLDOUT = ("PR-005", "PR-007", "PR-009")
HOLDOUT_MIN = 2
HOLDOUT_MAX = 3
DEFECTS_PER_PR: dict[str, int] = {
    "PR-001": 3,
    **{pr_id: 2 for pr_id in EXPECTED_PRS[1:]},
}
EXPECTED_DEFECTS = sum(DEFECTS_PER_PR.values())
SEVERITIES = ("blocker", "major", "minor", "nit")

DEFECT_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["id", "file", "line", "severity", "rule", "description"],
    "additionalProperties": False,
    "properties": {
        "id": {"type": "string", "minLength": 1, "pattern": r"PR-\d{3}-D\d+"},
        "file": {"type": "string", "minLength": 1},
        "line": {"type": "integer"},
        "severity": {"type": "string", "minLength": 1},
        "rule": {"type": "string", "minLength": 1, "pattern": r"[A-Z][A-Z0-9-]*"},
        "description": {"type": "string", "minLength": 1},
    },
}

PR_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["id", "file", "defects"],
    "additionalProperties": False,
    "properties": {
        "id": {"type": "string", "minLength": 1},
        "file": {"type": "string", "minLength": 1},
        "defects": {"type": "array", "items": DEFECT_SCHEMA},
    },
}

EXPECTED_SCHEMA: dict[str, Any] = {
    "type": "object",
    "required": ["version", "lineNumbering", "holdout", "prs"],
    "additionalProperties": False,
    "properties": {
        "version": {"type": "integer"},
        "lineNumbering": {"type": "string", "enum": ["new-file"]},
        "holdout": {
            "type": "array",
            "items": {"type": "string", "minLength": 1},
        },
        "prs": {"type": "array", "items": PR_SCHEMA},
    },
}

HUNK_HEADER = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@")
FRONTMATTER_ID = re.compile(r"^id:\s*([A-Za-z0-9_-]+)\s*$")


@dataclass(frozen=True)
class Violation:
    """A single expectation violation."""

    path: str
    code: str
    message: str

    def __str__(self) -> str:
        return f"{self.path}: {self.code}: {self.message}"


def _type_matches(value: Any, expected: str) -> bool:
    if expected == "object":
        return isinstance(value, dict)
    if expected == "array":
        return isinstance(value, list)
    if expected == "string":
        return isinstance(value, str)
    if expected == "integer":
        return isinstance(value, int) and not isinstance(value, bool)
    if expected == "boolean":
        return isinstance(value, bool)
    return True


def schema_violations(
    value: Any,
    schema: dict[str, Any],
    path: str = "$",
) -> list[Violation]:
    """Validate *value* against the small JSON Schema subset used here."""

    expected_type = schema.get("type")
    if expected_type is not None and not _type_matches(value, expected_type):
        return [
            Violation(
                path,
                "schema_violation",
                f"expected {expected_type}, got {type(value).__name__}",
            )
        ]

    violations: list[Violation] = []

    allowed_values = schema.get("enum")
    if allowed_values is not None and value not in allowed_values:
        violations.append(
            Violation(
                path,
                "schema_violation",
                f"expected one of {', '.join(str(item) for item in allowed_values)}",
            )
        )

    if expected_type == "object":
        properties = schema.get("properties", {})
        for key in schema.get("required", []):
            if key not in value:
                violations.append(
                    Violation(path, "schema_violation", f"missing required field '{key}'")
                )
        if schema.get("additionalProperties") is False:
            for key in value:
                if key not in properties:
                    violations.append(
                        Violation(
                            path,
                            "schema_violation",
                            f"unexpected field '{key}'",
                        )
                    )
        for key, child_schema in properties.items():
            if key in value:
                violations.extend(
                    schema_violations(value[key], child_schema, f"{path}.{key}")
                )
    elif expected_type == "array":
        child_schema = schema.get("items")
        if child_schema is not None:
            for index, item in enumerate(value):
                violations.extend(
                    schema_violations(item, child_schema, f"{path}[{index}]")
                )
    elif expected_type == "string":
        if len(value) < int(schema.get("minLength", 0)):
            violations.append(
                Violation(
                    path,
                    "schema_violation",
                    f"string is shorter than {schema['minLength']}",
                )
            )
        pattern = schema.get("pattern")
        if pattern is not None and re.fullmatch(pattern, value) is None:
            violations.append(
                Violation(path, "schema_violation", f"string does not match {pattern}")
            )

    return violations


def parse_added_lines(diff_text: str) -> dict[str, set[int]]:
    """Return ``{new_path: {added_line_numbers}}`` from a unified diff.

    Hunk counts are not enforced: PR-001 predates this validator and its
    headers are approximate. Only the ``@@ ... +start ... @@`` start line is
    used, which is enough to anchor added lines in new-file numbering.
    """

    files: dict[str, set[int]] = {}
    current: str | None = None
    new_line = 0
    in_hunk = False

    for raw in diff_text.splitlines():
        if raw.startswith("diff --git "):
            current = None
            in_hunk = False
            continue
        if raw.startswith("+++ "):
            target = raw[4:].split("\t", 1)[0].strip()
            if target == "/dev/null":
                current = None
            else:
                if target.startswith("b/"):
                    target = target[2:]
                current = target
                files.setdefault(target, set())
            in_hunk = False
            continue
        if raw.startswith("@@ "):
            match = HUNK_HEADER.match(raw)
            if match is not None and current is not None:
                new_line = int(match.group(1))
                in_hunk = True
            else:
                in_hunk = False
            continue
        if not in_hunk or current is None:
            continue
        if raw.startswith("\\"):
            continue
        if raw.startswith("+"):
            files[current].add(new_line)
            new_line += 1
        elif raw.startswith("-"):
            continue
        else:
            new_line += 1

    return files


def load_rule_ids(corpus_dir: Path) -> set[str]:
    """Collect document ids from corpus frontmatter, excluding the index."""

    rule_ids: set[str] = set()
    if not corpus_dir.is_dir():
        return rule_ids

    for path in sorted(corpus_dir.rglob("*.md")):
        lines = path.read_text(encoding="utf-8").splitlines()
        if not lines or lines[0].strip() != "---":
            continue
        for line in lines[1:]:
            if line.strip() == "---":
                break
            match = FRONTMATTER_ID.match(line)
            if match is not None:
                rule_ids.add(match.group(1))
                break

    rule_ids.discard("README")
    return rule_ids


def _resolve_relative(path_text: str, base: Path) -> Path:
    path = Path(path_text)
    return path if path.is_absolute() else base / path


def validate_expected(
    expected_path: Path,
    corpus_dir: Path | None = None,
) -> list[Violation]:
    """Validate *expected_path* and return every violation found."""

    expected_path = Path(expected_path)
    if not expected_path.is_file():
        return [
            Violation(
                str(expected_path),
                "missing_expected",
                "expected.json does not exist",
            )
        ]

    try:
        data = json.loads(expected_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as error:
        return [
            Violation(str(expected_path), "invalid_json", f"cannot parse JSON: {error}")
        ]

    schema_errors = schema_violations(data, EXPECTED_SCHEMA)
    if schema_errors:
        return schema_errors

    if corpus_dir is None:
        corpus_dir = Path(__file__).resolve().parents[2] / "corpus"
    corpus_dir = Path(corpus_dir)

    violations: list[Violation] = []
    corpus_available = corpus_dir.is_dir()
    if not corpus_available:
        violations.append(
            Violation(
                str(corpus_dir),
                "missing_corpus",
                "corpus directory does not exist; rule ids cannot be checked",
            )
        )
    rule_ids = load_rule_ids(corpus_dir) if corpus_available else set()

    if data["version"] != EXPECTED_VERSION:
        violations.append(
            Violation(
                str(expected_path),
                "unsupported_version",
                f"expected schema version {EXPECTED_VERSION}, found {data['version']}",
            )
        )

    holdout: list[str] = data["holdout"]
    if not HOLDOUT_MIN <= len(holdout) <= HOLDOUT_MAX:
        violations.append(
            Violation(
                str(expected_path),
                "wrong_holdout_size",
                f"hold-out must name {HOLDOUT_MIN} to {HOLDOUT_MAX} PRs, "
                f"found {len(holdout)}",
            )
        )

    seen_holdout: set[str] = set()
    for pr_id in holdout:
        if pr_id in seen_holdout:
            violations.append(
                Violation(
                    str(expected_path),
                    "duplicate_holdout",
                    f"hold-out PR '{pr_id}' appears more than once",
                )
            )
        seen_holdout.add(pr_id)
        if pr_id not in EXPECTED_PRS:
            violations.append(
                Violation(
                    str(expected_path),
                    "unknown_holdout",
                    f"hold-out PR '{pr_id}' is not part of the golden set",
                )
            )

    prs: list[dict[str, Any]] = data["prs"]
    if len(prs) != len(EXPECTED_PRS):
        violations.append(
            Violation(
                str(expected_path),
                "wrong_pr_count",
                f"expected {len(EXPECTED_PRS)} PRs, found {len(prs)}",
            )
        )

    seen_prs: set[str] = set()
    for index, pr in enumerate(prs):
        pr_id = pr["id"]
        if pr_id in seen_prs:
            violations.append(
                Violation(
                    f"prs[{index}].id",
                    "duplicate_pr",
                    f"PR id '{pr_id}' appears more than once",
                )
            )
        seen_prs.add(pr_id)

    missing_prs = [pr_id for pr_id in EXPECTED_PRS if pr_id not in seen_prs]
    for pr_id in missing_prs:
        violations.append(
            Violation(
                str(expected_path),
                "missing_pr",
                f"expected PR '{pr_id}' is absent",
            )
        )
    for pr_id in sorted(seen_prs - set(EXPECTED_PRS)):
        violations.append(
            Violation(
                str(expected_path),
                "unexpected_pr",
                f"PR '{pr_id}' is not part of the golden set",
            )
        )

    total_defects = 0
    seen_defect_ids: set[str] = set()

    for index, pr in enumerate(prs):
        pr_id = pr["id"]
        defects: list[dict[str, Any]] = pr["defects"]
        total_defects += len(defects)

        expected_count = DEFECTS_PER_PR.get(pr_id, 2)
        if len(defects) != expected_count:
            violations.append(
                Violation(
                    f"prs[{index}].defects",
                    "wrong_defect_count",
                    f"{pr_id} should have {expected_count} seeded defects, "
                    f"found {len(defects)}",
                )
            )

        diff_path = _resolve_relative(pr["file"], expected_path.parent)
        if not diff_path.is_file():
            violations.append(
                Violation(
                    str(diff_path),
                    "missing_diff",
                    f"diff for {pr_id} does not exist",
                )
            )
            added_lines: dict[str, set[int]] = {}
        else:
            added_lines = parse_added_lines(diff_path.read_text(encoding="utf-8"))

        for defect_index, defect in enumerate(defects):
            location = f"prs[{index}].defects[{defect_index}]"
            defect_id = defect["id"]
            if defect_id in seen_defect_ids:
                violations.append(
                    Violation(
                        f"{location}.id",
                        "duplicate_defect_id",
                        f"defect id '{defect_id}' appears more than once",
                    )
                )
            seen_defect_ids.add(defect_id)

            severity = defect["severity"]
            if severity not in SEVERITIES:
                violations.append(
                    Violation(
                        f"{location}.severity",
                        "invalid_severity",
                        f"'{severity}' is not one of {', '.join(SEVERITIES)}",
                    )
                )

            rule = defect["rule"]
            if corpus_available and rule not in rule_ids:
                violations.append(
                    Violation(
                        f"{location}.rule",
                        "unknown_rule",
                        f"rule '{rule}' does not exist in {corpus_dir}",
                    )
                )

            defect_file = defect["file"]
            if defect_file not in added_lines:
                violations.append(
                    Violation(
                        f"{location}.file",
                        "file_not_in_diff",
                        f"'{defect_file}' does not appear as a new file path in "
                        f"{diff_path.name}",
                    )
                )

            line = defect["line"]
            if line < 1:
                violations.append(
                    Violation(
                        f"{location}.line",
                        "invalid_line",
                        f"line must be positive, found {line}",
                    )
                )
            elif defect_file in added_lines and line not in added_lines[defect_file]:
                violations.append(
                    Violation(
                        f"{location}.line",
                        "line_not_added",
                        f"line {line} is not an added line in {defect_file}",
                    )
                )

            if not defect["description"].strip():
                violations.append(
                    Violation(
                        f"{location}.description",
                        "empty_description",
                        "description must not be empty",
                    )
                )

    if total_defects != EXPECTED_DEFECTS:
        violations.append(
            Violation(
                str(expected_path),
                "wrong_defect_total",
                f"expected {EXPECTED_DEFECTS} defects in total, found {total_defects}",
            )
        )

    return violations


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "expected",
        nargs="?",
        default=str(Path(__file__).resolve().parent / "expected.json"),
        help="path to expected.json (default: alongside this script)",
    )
    parser.add_argument(
        "--corpus",
        default=None,
        help="corpus root used for rule-id lookup (default: ../../corpus)",
    )
    args = parser.parse_args(argv)

    expected_path = Path(args.expected)
    corpus_dir = Path(args.corpus) if args.corpus is not None else None
    violations = validate_expected(expected_path, corpus_dir)

    pr_count = 0
    defect_count = 0
    try:
        data = json.loads(expected_path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("prs"), list):
            prs = data["prs"]
            pr_count = len(prs)
            defect_count = sum(
                len(pr.get("defects", []))
                for pr in prs
                if isinstance(pr, dict) and isinstance(pr.get("defects"), list)
            )
    except (OSError, json.JSONDecodeError):
        pass

    for violation in violations:
        print(violation)
    print(
        f"Validated {pr_count} PRs and {defect_count} defects; "
        f"{len(violations)} violation(s)."
    )
    return 1 if violations else 0


if __name__ == "__main__":
    sys.exit(main())
