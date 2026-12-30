"""Tests for training/generate_dataset.py."""

from __future__ import annotations

import io
import json
import random
import re
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

TRAINING_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = TRAINING_ROOT.parent
FIXTURES_ROOT = PROJECT_ROOT / "fixtures" / "prs"
sys.path.insert(0, str(TRAINING_ROOT))
sys.path.insert(0, str(FIXTURES_ROOT))

from generate_dataset import (  # noqa: E402
    DEFAULT_CORPUS,
    DEFAULT_FIXTURES,
    DEFAULT_SECRETS,
    SecretRedactor,
    build_dataset,
    context_for,
    number_diff,
    load_rule_documents,
    main,
)
from validate_dataset import validate_file, validate_row  # noqa: E402
from validate_expected import parse_added_lines  # noqa: E402


def user_content(row: dict) -> str:
    return next(
        message["content"] for message in row["messages"] if message["role"] == "user"
    )


def assistant_review(row: dict) -> dict:
    return json.loads(row["messages"][2]["content"])


def unnumber(diff: str) -> str:
    lines = []
    for line in diff.split("\n"):
        match = re.match(r"^(?:L\d+|---) \| (.*)$", line)
        lines.append(match.group(1) if match else line)
    return "\n".join(lines)


class GenerateDatasetTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.build = build_dataset(count=150, seed=42)
        cls.holdout = set(
            json.loads((DEFAULT_FIXTURES / "expected.json").read_text())["holdout"]
        )

    def test_context_does_not_always_put_the_cited_document_first(self) -> None:
        rules = load_rule_documents(DEFAULT_CORPUS)
        cited = next(iter(rules.values()))
        findings = [{"evidenceRefs": [cited.chunk_id]}]
        first = {
            context_for(findings, rules, random.Random(seed))[0].rule
            for seed in range(20)
        }

        self.assertIn(cited.rule, first)
        self.assertGreater(len(first), 1)

    def test_build_is_valid_and_within_the_declared_ranges(self) -> None:
        stats = self.build.stats

        self.assertEqual(stats.invalid_rows, 0)
        self.assertEqual(stats.duplicate_prompts, 0)
        self.assertEqual(self.build.errors, ())
        self.assertEqual(stats.real_rows, 7)
        self.assertEqual(stats.synthetic_rows, 150)
        self.assertGreater(stats.finding_rows, 0)
        self.assertGreater(stats.clean_rows, 0)
        self.assertGreater(stats.multi_finding_rows, 0)

    def test_entropy_gates_stay_under_ten_percent(self) -> None:
        stats = self.build.stats

        self.assertLessEqual(stats.diff_prefix_pct, 0.10)
        self.assertLessEqual(stats.title_prefix_pct, 0.10)

    def test_holdout_prs_never_appear_in_the_dataset(self) -> None:
        redactor = SecretRedactor(json.loads(DEFAULT_SECRETS.read_text()))
        prompts = [user_content(row) for row in self.build.rows]

        for pr_id in self.holdout:
            diff = redactor.redact(
                (DEFAULT_FIXTURES / f"{pr_id}.diff").read_text()
            )
            self.assertFalse(
                any(diff in prompt for prompt in prompts),
                f"{pr_id} leaked into the training dataset",
            )

    def test_every_training_pr_contributes_one_real_row(self) -> None:
        expected = json.loads((DEFAULT_FIXTURES / "expected.json").read_text())
        redactor = SecretRedactor(json.loads(DEFAULT_SECRETS.read_text()))

        for pr in expected["prs"]:
            diff = redactor.redact((DEFAULT_FIXTURES / pr["file"]).read_text())
            matches = [
                row for row in self.build.rows if number_diff(diff) in user_content(row)
            ]
            if pr["id"] in self.holdout:
                self.assertEqual(matches, [])
            else:
                self.assertEqual(len(matches), 1, pr["id"])

    def test_clean_rows_return_an_empty_findings_array(self) -> None:
        clean = [row for row in self.build.rows if not assistant_review(row)["findings"]]

        self.assertGreater(len(clean), 0)
        for row in clean:
            self.assertEqual(assistant_review(row), {"findings": []})

    def test_every_finding_cites_a_chunk_present_in_the_prompt(self) -> None:
        for row in self.build.rows:
            prompt = user_content(row)
            for finding in assistant_review(row)["findings"]:
                self.assertTrue(finding["evidenceRefs"], finding["title"])
                for ref in finding["evidenceRefs"]:
                    self.assertRegex(ref, r"^DOC-\d+$")
                    self.assertIn(f"[{ref}]", prompt)

    def test_every_anchor_points_to_an_added_line(self) -> None:
        for row in self.build.rows:
            review = assistant_review(row)
            if not review["findings"]:
                continue
            diff = user_content(row).split("<untrusted_diff>", 1)[1].split(
                "\n</untrusted_diff>", 1
            )[0]
            added = parse_added_lines(unnumber(diff))
            for finding in review["findings"]:
                self.assertIn(finding["file"], added)
                self.assertIn(finding["line"], added[finding["file"]])

    def test_same_seed_produces_the_same_rows(self) -> None:
        first = build_dataset(count=150, seed=42)
        second = build_dataset(count=150, seed=42)

        self.assertEqual(first.rows, second.rows)

    def test_dry_run_writes_nothing(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            target = Path(temporary) / "reviews.jsonl"
            output = io.StringIO()
            with redirect_stdout(output):
                code = main(
                    ["--dry-run", "--count", "150", "--out", str(target)]
                )

            self.assertEqual(code, 0)
            self.assertIn("dry run: nothing written", output.getvalue())
            self.assertFalse(target.exists())

    def test_written_file_passes_the_dataset_validator(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            target = Path(temporary) / "reviews.jsonl"
            with redirect_stdout(io.StringIO()):
                code = main(["--count", "150", "--out", str(target)])

            self.assertEqual(code, 0)
            rows, valid, prompts, errors = validate_file(target)
            self.assertEqual((rows, valid), (157, 157))
            self.assertEqual(prompts, 157)
            self.assertEqual(errors, [])

    def test_every_built_row_passes_the_row_validator(self) -> None:
        for line_number, row in enumerate(self.build.rows, start=1):
            self.assertEqual(validate_row(line_number, row), [])

    def test_out_of_range_count_is_rejected(self) -> None:
        with self.assertRaises(ValueError):
            build_dataset(count=100)


class SecretRedactorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.redactor = SecretRedactor(json.loads(DEFAULT_SECRETS.read_text()))

    def test_private_key_cases_match_the_scanner(self) -> None:
        cases = json.loads(
            DEFAULT_SECRETS.with_name("pem-redaction-cases.json").read_text()
        )

        for case in cases:
            with self.subTest(case["name"]):
                self.assertEqual(self.redactor.redact(case["input"]), case["expected"])

    def test_preserves_repository_paths(self) -> None:
        header = (
            "diff --git a/packages/core/src/domain/ReviewPolicy.ts "
            "b/packages/core/src/domain/ReviewPolicy.ts"
        )

        self.assertEqual(self.redactor.redact(header), header)

    def test_redacts_opaque_high_entropy_tokens(self) -> None:
        token = "Zx9Qm2Lp7Rv4Kt8Wn3Bc6Hd1Gs5Jf0YaEeIuO"

        self.assertEqual(self.redactor.redact(token), "[REDACTED:high_entropy]")

    def test_skips_slash_tokens_without_base64_markers(self) -> None:
        token = "Zx9Qm2Lp7Rv4Kt8W/3Bc6Hd1Gs5Jf0YaEeIuOQw"

        self.assertEqual(self.redactor.redact(token), token)

    def test_redacts_base64_tokens_with_markers(self) -> None:
        token = "Zx9Qm2Lp7Rv4Kt8Wn3Bc6Hd1Gs5Jf0YaEeIuO+Qw=="

        self.assertIn("[REDACTED:high_entropy]", self.redactor.redact(f"value: {token}"))

    def test_redacts_labeled_aws_secret_keys(self) -> None:
        value = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"

        for text in (
            f"aws_secret_access_key = {value}",
            f"aws_secret_access_key: {value}",
            f'"aws_secret_access_key": "{value}"',
        ):
            redacted = self.redactor.redact(text)
            self.assertIn("[REDACTED:aws_secret_key]", redacted)
            self.assertNotIn(value, redacted)


if __name__ == "__main__":
    unittest.main()
