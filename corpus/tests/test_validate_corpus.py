"""Tests for corpus/validate_corpus.py."""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path

CORPUS_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(CORPUS_ROOT))

from validate_corpus import validate_corpus  # noqa: E402


def make_document(document_id: str = "ADR-001", body: str | None = None) -> str:
    text = body if body is not None else "# Context\n\nThe service needs a decision.\n"
    return f"""---
id: {document_id}
title: Example decision
source: https://example.com/reference
tags:
  - architecture
  - testing
updated: 2026-12-03
---

{text}"""


def codes_for(root: Path) -> set[str]:
    return {violation.code for violation in validate_corpus(root)}


class ValidateCorpusTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)

    def tearDown(self) -> None:
        self.temporary.cleanup()

    def write(self, name: str, text: str) -> Path:
        path = self.root / name
        path.write_text(text, encoding="utf-8")
        return path

    def test_valid_corpus_has_no_violations(self) -> None:
        self.write("ADR-001.md", make_document())
        self.write("STYLE-001.md", make_document("STYLE-001"))

        self.assertEqual(validate_corpus(self.root), [])

    def test_duplicate_id_is_reported(self) -> None:
        self.write("ADR-001.md", make_document("ADR-001"))
        self.write("ADR-002.md", make_document("ADR-001"))

        self.assertIn("duplicate_id", codes_for(self.root))

    def test_missing_frontmatter_is_reported(self) -> None:
        self.write("ADR-001.md", "# Context\n\nNo frontmatter here.\n")

        self.assertIn("missing_frontmatter", codes_for(self.root))

    def test_empty_body_is_reported(self) -> None:
        self.write("ADR-001.md", make_document(body="\n\n   \n"))

        self.assertIn("empty_body", codes_for(self.root))

    def test_repository_corpus_is_valid(self) -> None:
        self.assertEqual(validate_corpus(CORPUS_ROOT), [])


if __name__ == "__main__":
    unittest.main()
