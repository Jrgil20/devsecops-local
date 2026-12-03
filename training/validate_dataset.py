#!/usr/bin/env python3
"""Validate the ChatML review dataset used to fine-tune the LoRA adapter.

Each JSONL row must contain exactly three messages in ChatML order
(``system``, ``user``, ``assistant``), every message must have non-empty
content, and the assistant message must carry a JSON review object with a
``findings`` array. Every finding must declare a severity in
``blocker | major | minor | nit``. User prompts are compared case- and
whitespace-insensitively: a repeated prompt is an error.

Usage:
    python3 training/validate_dataset.py <dataset.jsonl>

Exit codes: 0 when the dataset is valid, 1 when any error is found.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

ROLES = ("system", "user", "assistant")
SEVERITIES = ("blocker", "major", "minor", "nit")


def normalize_prompt(text: str) -> str:
    """Return the case- and whitespace-insensitive key for a user prompt."""
    return " ".join(text.split()).lower()


def extract_review(content: str) -> dict[str, Any] | None:
    """Parse the JSON review object from an assistant message.

    Accepts a bare JSON object, a fenced ```json block, or an object embedded
    in surrounding prose. Returns ``None`` when no JSON object can be parsed.
    """
    text = content.strip()
    if text.startswith("```"):
        lines = text.splitlines()[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()

    try:
        payload = json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start == -1 or end <= start:
            return None
        try:
            payload = json.loads(text[start : end + 1])
        except json.JSONDecodeError:
            return None

    return payload if isinstance(payload, dict) else None


def validate_review(content: str) -> str | None:
    """Return an error message for an invalid review, or ``None`` when valid."""
    review = extract_review(content)
    if review is None:
        return "assistant content does not contain a JSON object"

    findings = review.get("findings")
    if not isinstance(findings, list):
        return 'assistant review is missing a "findings" array'

    for index, finding in enumerate(findings):
        if not isinstance(finding, dict):
            return f"finding {index} is not a JSON object"
        severity = finding.get("severity")
        if severity not in SEVERITIES:
            return (
                f"finding {index} has invalid severity {severity!r} "
                f"(expected one of: {', '.join(SEVERITIES)})"
            )
    return None


def validate_row(line_number: int, row: Any) -> list[str]:
    """Validate one parsed row and return every error found."""
    prefix = f"line {line_number}"
    if not isinstance(row, dict):
        return [f"{prefix}: row must be a JSON object"]

    messages = row.get("messages")
    if not isinstance(messages, list) or not messages:
        return [f'{prefix}: missing or empty "messages" array']

    errors: list[str] = []
    roles = tuple(
        message.get("role") if isinstance(message, dict) else None
        for message in messages
    )
    if roles != ROLES:
        errors.append(f"{prefix}: expected roles {ROLES}, got {roles}")

    for index, message in enumerate(messages):
        role = message.get("role") if isinstance(message, dict) else None
        content = message.get("content") if isinstance(message, dict) else None
        if not isinstance(content, str) or not content.strip():
            errors.append(f"{prefix}: empty content in message {index} ({role!r})")
    if errors:
        return errors

    review_error = validate_review(messages[2]["content"])
    if review_error is not None:
        errors.append(f"{prefix}: {review_error}")
    return errors


def validate_file(path: Path) -> tuple[int, int, int, list[str]]:
    """Validate a JSONL file and return (rows, valid, distinct_prompts, errors)."""
    rows = 0
    valid_rows = 0
    errors: list[str] = []
    prompts: dict[str, int] = {}

    for line_number, line in enumerate(
        path.read_text(encoding="utf-8").splitlines(), start=1
    ):
        if not line.strip():
            continue
        rows += 1
        try:
            row = json.loads(line)
        except json.JSONDecodeError as exc:
            errors.append(f"line {line_number}: invalid JSON ({exc.msg})")
            continue

        row_errors = validate_row(line_number, row)
        if not row_errors:
            user_content = next(
                message["content"]
                for message in row["messages"]
                if message["role"] == "user"
            )
            key = normalize_prompt(user_content)
            if key in prompts:
                row_errors.append(
                    f"line {line_number}: duplicate user prompt "
                    f"(first seen on line {prompts[key]})"
                )
            else:
                prompts[key] = line_number

        errors.extend(row_errors)
        if not row_errors:
            valid_rows += 1

    return rows, valid_rows, len(prompts), errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate a ChatML JSONL dataset for the review LoRA."
    )
    parser.add_argument("dataset", type=Path, help="Path to the JSONL dataset.")
    args = parser.parse_args(argv)

    if not args.dataset.is_file():
        print(f"error: dataset not found: {args.dataset}", file=sys.stderr)
        return 1

    rows, valid_rows, distinct_prompts, errors = validate_file(args.dataset)
    print(f"Validated {rows} row(s) from {args.dataset}")

    if errors:
        for error in errors:
            print(error, file=sys.stderr)
        print(
            f"[FAIL] {len(errors)} error(s); {valid_rows}/{rows} row(s) valid, "
            f"{distinct_prompts} distinct prompt(s)",
            file=sys.stderr,
        )
        return 1

    print(
        f"[OK] {valid_rows} row(s) valid, {distinct_prompts} distinct prompt(s)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
