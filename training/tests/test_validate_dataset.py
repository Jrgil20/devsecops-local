"""Acceptance tests for training/validate_dataset.py, exercised through its CLI."""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "validate_dataset.py"


def review(findings=None):
    if findings is None:
        findings = [
            {
                "severity": "major",
                "title": "Domain imports infrastructure",
                "message": "src/domain/user.ts imports the database client.",
                "suggestion": "Move the client behind a port.",
            }
        ]
    return json.dumps({"findings": findings})


def row(prompt="Review this diff", assistant=None):
    return {
        "messages": [
            {"role": "system", "content": "You review pull requests for layering issues."},
            {"role": "user", "content": prompt},
            {
                "role": "assistant",
                "content": review() if assistant is None else assistant,
            },
        ]
    }


def write_jsonl(path, rows):
    path.write_text(
        "".join(json.dumps(item) + "\n" for item in rows), encoding="utf-8"
    )
    return path


class ValidateDatasetTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)

    def run_cli(self, rows=None, path=None):
        if path is None:
            path = write_jsonl(self.tmp / "dataset.jsonl", rows)
        return subprocess.run(
            [sys.executable, "-I", str(SCRIPT), str(path)],
            capture_output=True,
            text=True,
        )

    def test_accepts_a_valid_dataset(self):
        result = self.run_cli([row("Review diff A"), row("Review diff B")])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("2", result.stdout)
        self.assertIn("valid", result.stdout.lower())

    def test_accepts_an_assistant_review_inside_a_code_fence(self):
        fenced = "```json\n" + review() + "\n```"
        result = self.run_cli([row("Review diff A", assistant=fenced)])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_rejects_a_review_without_a_findings_array(self):
        result = self.run_cli(
            [row("Review diff A", assistant='{"summary": "looks fine"}')]
        )
        self.assertEqual(result.returncode, 1)
        self.assertIn("findings", result.stderr)

    def test_rejects_an_unknown_severity(self):
        bad = json.dumps({"findings": [{"severity": "critical"}]})
        result = self.run_cli([row("Review diff A", assistant=bad)])
        self.assertEqual(result.returncode, 1)
        self.assertIn("severity", result.stderr)

    def test_rejects_roles_out_of_order(self):
        broken = row("Review diff A")
        broken["messages"] = [
            broken["messages"][1],
            broken["messages"][0],
            broken["messages"][2],
        ]
        result = self.run_cli([broken])
        self.assertEqual(result.returncode, 1)
        self.assertIn("roles", result.stderr.lower())

    def test_rejects_empty_message_content(self):
        result = self.run_cli([row("   ")])
        self.assertEqual(result.returncode, 1)
        self.assertIn("empty", result.stderr.lower())

    def test_detects_duplicate_prompts_ignoring_case_and_spacing(self):
        result = self.run_cli([row("Review  this diff"), row("review this DIFF")])
        self.assertEqual(result.returncode, 1)
        self.assertIn("duplicate", result.stderr.lower())

    def test_rejects_an_invalid_json_line(self):
        path = self.tmp / "broken.jsonl"
        path.write_text('{"messages": [}\n', encoding="utf-8")
        result = self.run_cli(path=path)
        self.assertEqual(result.returncode, 1)
        self.assertIn("invalid json", result.stderr.lower())

    def test_reports_a_missing_file(self):
        result = self.run_cli(path=self.tmp / "absent.jsonl")
        self.assertEqual(result.returncode, 1)


if __name__ == "__main__":
    unittest.main()
