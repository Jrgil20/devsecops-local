"""Acceptance tests for training/split_dataset.py, exercised through its CLI."""

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "split_dataset.py"


def row(prompt, answer='{"findings": []}'):
    return {
        "messages": [
            {"role": "system", "content": "You review pull requests."},
            {"role": "user", "content": prompt},
            {"role": "assistant", "content": answer},
        ]
    }


def read_rows(path):
    return [
        json.loads(line)
        for line in path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]


def prompts(path):
    return [
        next(message["content"] for message in item["messages"] if message["role"] == "user")
        for item in read_rows(path)
    ]


def normalized(text):
    return " ".join(text.split()).lower()


class SplitDatasetTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)

    def run_cli(self, rows, seed=None):
        source = self.tmp / "dataset.jsonl"
        source.write_text(
            "".join(json.dumps(item) + "\n" for item in rows), encoding="utf-8"
        )
        train = self.tmp / "train.jsonl"
        holdout = self.tmp / "holdout.jsonl"
        command = [
            sys.executable,
            "-I",
            str(SCRIPT),
            "--input",
            str(source),
            "--train-out",
            str(train),
            "--holdout-out",
            str(holdout),
        ]
        if seed is not None:
            command += ["--seed", str(seed)]
        result = subprocess.run(command, capture_output=True, text=True)
        return result, train, holdout

    def test_creates_an_80_20_disjoint_split(self):
        rows = [row(f"Review diff {i}") for i in range(20)]
        result, train, holdout = self.run_cli(rows)
        self.assertEqual(result.returncode, 0, result.stderr)
        train_prompts = {normalized(prompt) for prompt in prompts(train)}
        holdout_prompts = {normalized(prompt) for prompt in prompts(holdout)}
        self.assertFalse(train_prompts & holdout_prompts)
        self.assertEqual(len(prompts(train)) + len(prompts(holdout)), 20)
        self.assertEqual(len(prompts(holdout)), 4)

    def test_prompts_differing_only_in_case_or_spacing_stay_together(self):
        variants = ["Fix  the bug", "fix the BUG", " FIX THE BUG "]
        rows = [row(variants[i % len(variants)]) for i in range(9)]
        rows += [row(f"Review diff {i}") for i in range(11)]
        result, train, holdout = self.run_cli(rows)
        self.assertEqual(result.returncode, 0, result.stderr)
        train_keys = {normalized(prompt) for prompt in prompts(train)}
        holdout_keys = {normalized(prompt) for prompt in prompts(holdout)}
        expected = {normalized("fix the bug")} | {
            normalized(f"Review diff {i}") for i in range(11)
        }
        self.assertEqual(train_keys | holdout_keys, expected)
        self.assertFalse(train_keys & holdout_keys)
        grouped = [
            normalized(prompt)
            for prompt in prompts(train) + prompts(holdout)
            if normalized(prompt) == normalized("fix the bug")
        ]
        self.assertEqual(len(grouped), 9)
        self.assertNotEqual(
            normalized("fix the bug") in train_keys,
            normalized("fix the bug") in holdout_keys,
        )

    def test_split_is_deterministic_with_seed_42(self):
        rows = [row(f"Review diff {i}") for i in range(17)]
        _, first_train, first_holdout = self.run_cli(rows)
        first_train_text = first_train.read_text(encoding="utf-8")
        first_holdout_text = first_holdout.read_text(encoding="utf-8")
        _, second_train, second_holdout = self.run_cli(rows)
        self.assertEqual(first_train_text, second_train.read_text(encoding="utf-8"))
        self.assertEqual(
            first_holdout_text, second_holdout.read_text(encoding="utf-8")
        )

    def test_keeps_every_row(self):
        rows = [row(f"Prompt {i % 4}") for i in range(10)]
        result, train, holdout = self.run_cli(rows)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(read_rows(train)) + len(read_rows(holdout)), 10)

    def test_single_prompt_group_never_leaks_into_holdout(self):
        rows = [row("one prompt") for _ in range(5)]
        result, train, holdout = self.run_cli(rows)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(len(read_rows(train)), 5)
        self.assertEqual(len(read_rows(holdout)), 0)

    def test_rejects_a_row_without_a_user_message(self):
        broken = {
            "messages": [
                {"role": "system", "content": "s"},
                {"role": "assistant", "content": "a"},
            ]
        }
        result, _, _ = self.run_cli([broken])
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("user", result.stderr.lower())


if __name__ == "__main__":
    unittest.main()
