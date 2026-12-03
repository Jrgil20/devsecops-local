#!/usr/bin/env python3
"""Split a validated ChatML review dataset into train and holdout partitions.

The split is deterministic for a fixed seed (42 by default) and groups rows by
their normalized user prompt (case- and whitespace-insensitive), so the same
prompt never appears in both partitions. Whole prompt groups are assigned to
the holdout, smallest groups first, until about 20% of the rows are held out.
Row order inside each partition follows the input file.

Usage:
    python3 training/split_dataset.py \\
        --input dataset/reviews.jsonl \\
        --train-out /tmp/train.jsonl \\
        --holdout-out /tmp/holdout.jsonl

Exit codes: 0 on success, 1 when the input cannot be read or parsed.
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from pathlib import Path
from typing import Any

DEFAULT_SEED = 42
HOLDOUT_RATIO = 0.2


def normalize_prompt(text: str) -> str:
    """Return the case- and whitespace-insensitive key for a user prompt."""
    return " ".join(text.split()).lower()


def user_prompt(row: Any) -> str:
    """Return the non-empty user message content of a ChatML row."""
    messages = row.get("messages") if isinstance(row, dict) else None
    if not isinstance(messages, list) or not messages:
        raise ValueError("row has no messages array")
    for message in messages:
        if isinstance(message, dict) and message.get("role") == "user":
            content = message.get("content")
            if isinstance(content, str) and content.strip():
                return content
            raise ValueError("user message is empty")
    raise ValueError("row has no user message")


def split_rows(
    rows: list[dict[str, Any]], seed: int = DEFAULT_SEED
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Return (train, holdout) partitions with disjoint normalized prompts."""
    keyed = [(normalize_prompt(user_prompt(row)), row) for row in rows]
    groups: dict[str, list[dict[str, Any]]] = {}
    for key, row in keyed:
        groups.setdefault(key, []).append(row)

    target = int(len(rows) * HOLDOUT_RATIO + 0.5)
    shuffled = list(groups)
    random.Random(seed).shuffle(shuffled)
    # Stable sort keeps the seeded shuffle order among groups of equal size,
    # so the holdout reaches ~20% with the most distinct prompts possible.
    shuffled.sort(key=lambda key: len(groups[key]))

    holdout_keys: list[str] = []
    held = 0
    for key in shuffled:
        size = len(groups[key])
        if size + held >= len(rows):
            continue  # never move the whole dataset, or empty the train set
        if held + size > target:
            continue
        holdout_keys.append(key)
        held += size
        if held == target:
            break

    if not holdout_keys and target > 0 and len(groups) > 1:
        # Every prompt group is larger than the 20% target: hold the smallest
        # group instead of returning an empty holdout.
        smallest = min(shuffled, key=lambda key: len(groups[key]))
        if len(groups[smallest]) < len(rows):
            holdout_keys.append(smallest)

    held_keys = set(holdout_keys)
    train = [row for key, row in keyed if key not in held_keys]
    holdout = [row for key, row in keyed if key in held_keys]
    return train, holdout


def write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False) + "\n")


def load_jsonl(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for line_number, line in enumerate(
        path.read_text(encoding="utf-8").splitlines(), start=1
    ):
        if not line.strip():
            continue
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError as exc:
            raise ValueError(f"line {line_number}: invalid JSON ({exc.msg})") from exc
    return rows


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Deterministic prompt-disjoint train/holdout splitter."
    )
    parser.add_argument("--input", type=Path, required=True, help="ChatML JSONL input.")
    parser.add_argument(
        "--train-out", type=Path, required=True, help="Training JSONL output."
    )
    parser.add_argument(
        "--holdout-out", type=Path, required=True, help="Holdout JSONL output."
    )
    parser.add_argument(
        "--seed",
        type=int,
        default=DEFAULT_SEED,
        help=f"Deterministic shuffle seed (default: {DEFAULT_SEED}).",
    )
    args = parser.parse_args(argv)

    if not args.input.is_file():
        print(f"error: dataset not found: {args.input}", file=sys.stderr)
        return 1

    try:
        rows = load_jsonl(args.input)
        if not rows:
            raise ValueError("dataset is empty")
        train, holdout = split_rows(rows, seed=args.seed)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    write_jsonl(args.train_out, train)
    write_jsonl(args.holdout_out, holdout)

    total = len(rows)
    print(f"Split {total} row(s) with seed {args.seed}")
    print(
        f"Train:   {len(train)} row(s) ({len(train) / total * 100:.1f}%) "
        f"-> {args.train_out}"
    )
    print(
        f"Holdout: {len(holdout)} row(s) ({len(holdout) / total * 100:.1f}%) "
        f"-> {args.holdout_out}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
