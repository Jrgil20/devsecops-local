"""Tests for fixtures/prs/validate_expected.py."""

from __future__ import annotations

import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

PRS_ROOT = Path(__file__).resolve().parents[1]
PROJECT_ROOT = PRS_ROOT.parents[1]
CORPUS_ROOT = PROJECT_ROOT / "corpus"
sys.path.insert(0, str(PRS_ROOT))

from validate_expected import (  # noqa: E402
    EXPECTED_DEFECTS,
    EXPECTED_HOLDOUT,
    EXPECTED_VERSION,
    validate_expected,
)


class ValidateExpectedTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        for diff in sorted(PRS_ROOT.glob("PR-*.diff")):
            shutil.copy2(diff, self.root / diff.name)
        self.data = json.loads(
            (PRS_ROOT / "expected.json").read_text(encoding="utf-8")
        )

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def write_expected(self, data: dict) -> Path:
        path = self.root / "expected.json"
        path.write_text(json.dumps(data, indent=2), encoding="utf-8")
        return path

    def codes_for(self, data: dict) -> set[str]:
        return {
            violation.code
            for violation in validate_expected(
                self.write_expected(data),
                CORPUS_ROOT,
            )
        }

    def test_repository_expected_set_is_valid(self) -> None:
        violations = validate_expected(PRS_ROOT / "expected.json", CORPUS_ROOT)

        self.assertEqual(violations, [])
        self.assertEqual(EXPECTED_DEFECTS, 21)

    def test_repository_holdout_partition_is_the_documented_one(self) -> None:
        data = json.loads(
            (PRS_ROOT / "expected.json").read_text(encoding="utf-8")
        )

        self.assertEqual(data["version"], EXPECTED_VERSION)
        self.assertEqual(EXPECTED_HOLDOUT, ("PR-005", "PR-007", "PR-009"))
        self.assertEqual(tuple(data["holdout"]), EXPECTED_HOLDOUT)

    def test_valid_copied_set_has_no_violations(self) -> None:
        self.assertEqual(self.codes_for(self.data), set())

    def test_missing_pr_is_reported(self) -> None:
        self.data["prs"] = [
            pr for pr in self.data["prs"] if pr["id"] != "PR-010"
        ]

        self.assertIn("missing_pr", self.codes_for(self.data))

    def test_duplicate_defect_id_is_reported(self) -> None:
        first = self.data["prs"][1]["defects"][0]
        second = self.data["prs"][1]["defects"][1]
        second["id"] = first["id"]

        self.assertIn("duplicate_defect_id", self.codes_for(self.data))

    def test_invalid_severity_is_reported(self) -> None:
        self.data["prs"][1]["defects"][0]["severity"] = "critical"

        self.assertIn("invalid_severity", self.codes_for(self.data))

    def test_unknown_rule_is_reported(self) -> None:
        self.data["prs"][1]["defects"][0]["rule"] = "ARCH-999"

        self.assertIn("unknown_rule", self.codes_for(self.data))

    def test_line_outside_added_lines_is_reported(self) -> None:
        self.data["prs"][1]["defects"][0]["line"] = 999

        self.assertIn("line_not_added", self.codes_for(self.data))

    def test_file_outside_diff_is_reported(self) -> None:
        self.data["prs"][1]["defects"][0]["file"] = "src/not-in-the-diff.ts"

        self.assertIn("file_not_in_diff", self.codes_for(self.data))

    def test_line_numbering_mode_is_part_of_the_schema(self) -> None:
        self.data["lineNumbering"] = "diff-file"

        self.assertIn("schema_violation", self.codes_for(self.data))

    def test_missing_holdout_is_a_schema_violation(self) -> None:
        del self.data["holdout"]

        self.assertIn("schema_violation", self.codes_for(self.data))

    def test_holdout_size_must_stay_between_two_and_three(self) -> None:
        self.data["holdout"] = ["PR-001"]
        self.assertIn("wrong_holdout_size", self.codes_for(self.data))

        self.data["holdout"] = ["PR-001", "PR-002", "PR-003", "PR-004"]
        self.assertIn("wrong_holdout_size", self.codes_for(self.data))

    def test_unknown_holdout_pr_is_reported(self) -> None:
        self.data["holdout"] = ["PR-005", "PR-007", "PR-999"]

        self.assertIn("unknown_holdout", self.codes_for(self.data))

    def test_duplicate_holdout_pr_is_reported(self) -> None:
        self.data["holdout"] = ["PR-005", "PR-005", "PR-007"]

        self.assertIn("duplicate_holdout", self.codes_for(self.data))

    def test_older_schema_version_is_rejected(self) -> None:
        self.data["version"] = 1

        self.assertIn("unsupported_version", self.codes_for(self.data))


if __name__ == "__main__":
    unittest.main()
