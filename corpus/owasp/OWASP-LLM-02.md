---
id: OWASP-LLM-02
title: Sensitive information disclosure
source: https://genai.owasp.org/llmrisk/llm022025-sensitive-information-disclosure/
tags:
  - security
  - owasp
  - secrets
updated: 2026-12-03
---

# Sensitive information disclosure

## What must not leave the perimeter

The project promise is that proprietary code never reaches a cloud service. That promise is weaker than it looks if a secret is copied into a prompt, a report, a log, or an audit record. The local model can still memorise and repeat a value, and a report can be shared more widely than the repository.

| Data class | Examples | Handling |
|---|---|---|
| Credentials | API keys, tokens, private keys, passwords | Detect, redact, never prompt or persist |
| Personal data | Email addresses, phone numbers, names in fixtures | Minimise; avoid in demo material |
| Proprietary code | Diff content, internal paths, repository names | Keep local; redact absolute paths in output |
| System prompt | Internal rules and thresholds | Never reveal; no secrets in it |
| Tool output | Environment dumps, verbose errors | Filter before it enters context |

## Controls

1. Scan the diff, the retrieved chunks, and the report draft with the local secret patterns before any prompt is assembled.
2. Replace a match with a typed placeholder such as `[REDACTED:aws_access_key]`. Do not keep a reversible mapping in the report.
3. Apply path minimisation: report repository-relative paths only. An absolute home directory or mount point is not evidence.
4. Log an allowlisted set of fields. Raw prompts, raw diffs, environment values, and model responses are not loggable.
5. Filter the final report and the HTTP error body with the same redactor. A secret blocked at input can reappear in a model-generated explanation.
6. Scan corpus documents before indexing. A document that contains a live credential is quarantined and the index build fails closed.
7. Keep the system prompt free of keys and internal endpoints. The model does not need a credential to answer a review question.
8. Run the model and embeddings on loopback. A remote fallback is a configuration error, not a degraded mode.

## Example

```diff
-AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE
+AWS_ACCESS_KEY_ID=[REDACTED:aws_access_key]
```

The prompt sees the placeholder, the report says a credential was found at the changed line, and the audit event records `secret_detected` with a pattern id. None of those records contains the value. The finding is a blocker because a committed credential requires rotation, not only deletion from the diff.

## Detection limits

Regular expressions catch common token formats and private-key headers. Entropy checks catch random-looking strings but also flag hashes and test data. A high-entropy match is redacted first and reviewed later; the cost of a false positive is a less specific finding, while the cost of a false negative is a leak.

Do not send a suspected secret to the model for classification. That defeats the purpose. Classification uses local patterns and, when needed, a human decision. Test fixtures use synthetic values that are clearly marked and never valid credentials.

## Rules

- If the redactor is unavailable, the review fails closed. It does not run with raw input.
- A secret is never echoed in an error message, a validation detail, or a citation.
- Ten known patterns must produce zero secrets in prompt, report, and audit output.
- A finding that mentions a secret names the pattern and the location, not the value.
- Review treats a new log line containing request content as a blocker until the allowlist is updated.
