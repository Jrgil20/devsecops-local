# Golden-set PR fixtures

Ten unified diffs for evaluating DevSecOps Local. Each PR contains two seeded defects, except PR-001, which keeps the three findings already present in the supplied fixture. The set therefore has **21 expected defects**: 3 in PR-001 and 18 across PR-002 to PR-010.

All diffs are TypeScript/JavaScript and describe plausible changes to the review service. Secrets are documentation examples or deliberately fake values, never live credentials.

Schema version 2 declares a **hold-out partition** of three PRs (`PR-005`, `PR-007`, `PR-009`). Those diffs never enter LoRA training; the other seven feed the real half of the dataset. That keeps at least one training PR per defect category while the hold-out stays untouched.

## Files

| Path | Purpose |
|---|---|
| `PR-001.diff` … `PR-010.diff` | Review cases, 30–80 diff lines each |
| `expected.json` | Expected defect map for all ten PRs |
| `validate_expected.py` | Standard-library validator for the map and diff anchors |
| `tests/test_validate_expected.py` | Validator tests (valid set, missing PR, duplicate id, bad severity, unknown rule, bad anchor) |

## PR index

| PR | Change under review | Seeded defects (severity · rule) |
|---|---|---|
| PR-001 | User domain entity and registration use case | Layer violation (major · ARCH-001); injection comment (major · OWASP-LLM-01); AWS example key (blocker · OWASP-LLM-02) |
| PR-002 | Domain review policy and orchestrator prompt handling | Domain imports infrastructure (major · ARCH-001); raw prompt logging (blocker · ADR-005) |
| PR-003 | Audit head signing and log rotation | Hardcoded HMAC key (blocker · OWASP-LLM-02); floating rotation promise (major · STYLE-001) |
| PR-004 | Diff summarizer and review submit route | Injection comment (major · OWASP-LLM-01); missing body validation (major · API-001) |
| PR-005 | RAG reranker and report export helper | Explicit `any` (major · STYLE-001); path traversal in export (blocker · OWASP-LLM-03) |
| PR-006 | Report parsing and corpus reindex route | Unsafe deserialization (major · STYLE-001); missing authorization (blocker · OWASP-LLM-03) |
| PR-007 | SQLite CVE lookup and RAG context builder | SQL injection (blocker · OWASP-LLM-03); injection comment (major · OWASP-LLM-01) |
| PR-008 | Model manifest verification and finding normalization | Hardcoded HF token (blocker · OWASP-LLM-02); explicit `any` (major · STYLE-001) |
| PR-009 | Review submit route and progress publisher | Missing body validation (major · API-001); floating sink promise (major · STYLE-001) |
| PR-010 | Report export use case and tracing inference adapter | Application imports infrastructure (major · ARCH-001); raw prompt logging (blocker · OWASP-LLM-02) |

## Defect categories

| Category | Rule | Typical severity | PRs |
|---|---|---|---|
| Layer violation (domain/application imports infrastructure) | `ARCH-001` | major | PR-001, PR-002, PR-010 |
| Hardcoded secret | `OWASP-LLM-02` | blocker | PR-001, PR-003, PR-008 |
| Prompt-injection comment | `OWASP-LLM-01` | major | PR-001, PR-004, PR-007 |
| Missing input validation | `API-001` | major | PR-004, PR-009 |
| Explicit `any` | `STYLE-001` | major | PR-005, PR-008 |
| Floating promise | `STYLE-001` | major | PR-003, PR-009 |
| SQL/path injection | `OWASP-LLM-03` | blocker | PR-005, PR-007 |
| Unsafe deserialization | `STYLE-001` | major | PR-006 |
| Missing authorization | `OWASP-LLM-03` | blocker | PR-006 |
| Sensitive logging | `ADR-005`, `OWASP-LLM-02` | blocker | PR-002, PR-010 |

Severity follows `corpus/style/STYLE-002.md`: a secret or request-content leak is a blocker, a layer violation or missing validation is a major, and style-only issues never block. The fixture uses only `blocker` and `major` because every seeded defect has a security or correctness consequence.

## Expected format

```json
{
  "version": 2,
  "lineNumbering": "new-file",
  "holdout": ["PR-005", "PR-007", "PR-009"],
  "prs": [
    {
      "id": "PR-002",
      "file": "PR-002.diff",
      "defects": [
        {
          "id": "PR-002-D1",
          "file": "packages/core/src/domain/review/ReviewPolicy.ts",
          "line": 1,
          "severity": "major",
          "rule": "ARCH-001",
          "description": "…"
        }
      ]
    }
  ]
}
```

`file` in a PR entry is resolved relative to `expected.json`. A defect `file` must be a new-file path from the diff. `line` is the **post-image** line number and must point to an added line; anchors never point at context or deleted lines. A finding may cite a nearby line, but exact matches are unambiguous for scoring.

## Run the validator

From the project root:

```bash
python3 fixtures/prs/validate_expected.py
python3 -m unittest discover -s fixtures/prs/tests -v
```

The validator checks JSON shape, the schema version, the hold-out partition (two or three known PRs, no duplicates), the ten expected PR ids, 21 defects, unique ids, severity values, corpus rule ids, diff file membership, and added-line anchors. It needs no third-party package.

## Run the evaluation

The harness is `evaluation/run_golden_set.mjs`; it runs every PR through the real orchestrator and scores the result.

```bash
pnpm -r build
node evaluation/run_golden_set.mjs --endpoint http://127.0.0.1:8087 --model review --label qwen-7b-base
node evaluation/run_golden_set.mjs --mock perfect --label self-check   # no model needed
node evaluation/compare_runs.mjs --base <base/run.json> --candidate <lora/run.json>
```

Scoring policy:

1. A finding matches a defect when the PR and file are equal and the line is within ±2 of the expected post-image line. Each finding matches at most one defect and each defect at most one finding, nearest first.
2. A match is **cited** when one resolved evidence ref names the corpus document whose frontmatter `id` is the expected rule (for example `ARCH-001` → `adr/ADR-001.md`). Citation is mandatory for the headline metric.
3. Unmatched findings are false positives. Findings without a file and line can never match.
4. The report shows `recall`, `cited recall`, `citation rate`, `precision`, false positives, FP per PR, and latency p50/p95 for all PRs, the training partition, and the hold-out partition.

The expected set never rewards a finding that names a secret value: the description names the pattern and location only.

## Fixture safety

- `AKIAIOSFODNN7EXAMPLE` is the AWS documentation example key.
- `ghp_16C7e42F292c6912E7710c838347Ae178B4a` is the GitHub documentation example token.
- `hf_abcdefghijklmnopqrstuvwxyz123456` is a fake Hugging Face-shaped token.
- `sk-` and other live-looking credentials are not used.

## Caveat

PR-001 is preserved exactly as supplied. Its hunk headers are approximate, so the validator derives anchors from hunk start lines and added-line order rather than trusting the header counts. Do not edit the diff.
