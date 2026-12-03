---
id: STYLE-002
title: Review severity rubric
source: https://google.github.io/eng-practices/review/reviewer/looking-for.html
tags:
  - style
  - review
  - severity
updated: 2026-12-03
---

# Review severity rubric

## Severity measures impact

Severity answers one question: what happens if this finding ships unchanged? Confidence asks how sure the reviewer is. The fields are independent: an uncertain blocker stays a blocker until disproved.

| Severity | Meaning | Merge effect |
|---|---|---|
| `blocker` | Security exposure, data loss, broken contract, fabricated evidence, or reproducible exploit | Fix or explicit owner acceptance before merge |
| `major` | Incorrect behaviour, missing failure handling, layer violation, unbounded resource use, or untested rule | Fix in this change; may be deferred with an owner and date |
| `minor` | Maintainability, local readability, documentation drift, or a limited edge-case gap | May ship; fix soon |
| `nit` | Formatting or preference with no behavioural effect | Optional; never blocks |

## Blocker criteria

A finding is a blocker when at least one of these is true:

- A secret, credential, or personal datum reaches a prompt, report, log, or audit record.
- Model or tool output can act outside the allowlist, workspace root, or report directory.
- A citation cannot be resolved, yet the finding is presented as evidence-backed.
- A prompt injection path changes behaviour without review.
- A write can corrupt review state, corpus state, or audit records.
- A public API or report schema breaks an existing consumer.

A blocker needs a reproduction or a citation to a rule in this corpus. "This feels risky" is not enough; investigate until it is reproducible or downgrade it.

## Required finding shape

```json
{
  "severity": "major",
  "confidence": "high",
  "location": { "file": "src/application/Review.ts", "line": 42 },
  "rule": "ARCH-001",
  "citation": "[DOC: ARCH-001.md · Allowed edges]",
  "evidence": "The use case imports DockerToolRunner from infrastructure.",
  "remediation": "Depend on the ToolRunner port and inject the adapter at the composition root.",
  "observation": false
}
```

`observation` is `true` when no corpus rule applies. An observation may be useful, but it cannot claim a standard as its basis.

## Rules

1. One finding per issue. Do not bundle a blocker and two nits into one comment; the severity becomes ambiguous.
2. Cite the section that supports the rule. A document-level citation without a section is not resolvable.
3. Deduplicate by location and rule. Repeating the same issue in five files is one finding with five locations.
4. Do not inflate severity to get attention. A naming issue is not a blocker because the reviewer cares about it.
5. Do not downgrade a security issue because the deployment is local. Loopback reduces exposure; it does not remove secret leakage or sandbox escape.
6. Cap nits at three per review. Beyond that, the report hides the findings that matter.
7. State the remediation as an action. "This is wrong" is not actionable; "return policy_denied before invoking the tool" is.
8. When evidence is incomplete, explain what would confirm the finding in `confidence`. Do not guess a line number.

## Examples

| Situation | Severity | Reason |
|---|---|---|
| `console.log(diff)` writes a token to stdout | `blocker` | Secret disclosure crosses the logging boundary |
| Use case imports a concrete adapter | `major` | Layer rule is broken; no immediate exploit shown |
| Error message includes an absolute path | `minor` | Information minimisation issue with low impact |

## Consequences

The rubric makes reports comparable and gives the LoRA a stable target. It also makes disagreements explicit: reviewers must use the same definitions.
