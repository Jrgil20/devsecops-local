---
id: OWASP-LLM-04
title: Supply chain integrity for models and dependencies
source: https://genai.owasp.org/llmrisk/llm032025-supply-chain/
tags:
  - security
  - owasp
  - supply-chain
  - integrity
updated: 2026-12-03
---

# Supply chain integrity for models and dependencies

> Local corpus identifier. The OWASP Top 10 for LLM Applications 2025 files this risk as LLM03:2025 Supply Chain; `OWASP-LLM-04` reflects the project's index order, not the official number.

## Inventory

A local deployment is not automatically trustworthy. The assistant loads weights, an adapter, an embedding model, a vision model, npm packages, an MCP SDK, and a corpus. Each artifact can be replaced, corrupted, or silently updated.

| Artifact | Example | Integrity signal |
|---|---|---|
| Base model | Qwen2.5-Coder-1.5B-Instruct GGUF | SHA-256 of the GGUF file |
| LoRA adapter | Project review adapter | SHA-256 and training recipe revision |
| Vision model | Gemma 3 4B-it Q8_0 and `mmproj` | SHA-256 of both files |
| Embedding model | `bge-m3` F16 GGUF | SHA-256 and expected dimension |
| npm dependency | Fastify, MCP SDK | Lockfile and registry allowlist |
| Corpus | The documents in this directory | Git revision and per-file checksum |

## Controls

1. Pin dependency versions and commit the lockfile. CI installs with a frozen lockfile so a floating range cannot change the build.
2. Disable install scripts by default. A new package that needs a postinstall step requires an explicit review and a recorded reason.
3. Verify the SHA-256 of every model and adapter before loading it. A mismatch stops startup; it never falls back to another file.
4. Download artifacts outside runtime, from the recorded source, and keep the checksum with the artifact. The review process itself has no network access.
5. Record the model identifier, adapter hash, corpus hash, and dependency lockfile hash in every report. A report without attribution is not reproducible.
6. Review new dependencies for licence, maintenance, transitive weight, and necessity. Prefer the standard library and an existing adapter.
7. Version the corpus in Git, review changes like code, and rebuild the index from the checked-out revision. A reindex outside the corpus root is rejected.
8. Fail closed on a missing or mismatched hash. A warning in a log is not enough when the artifact influences every finding.

## Example

```json
{
  "model": "qwen2.5-coder-1.5b-instruct-q4_k_m.gguf",
  "sha256": "9f2c…",
  "adapter": "review-lora-q4_k_m.gguf",
  "adapterSha256": "41ab…",
  "corpusRevision": "a3f19c7",
  "lockfileSha256": "5d0e…"
}
```

The report embeds this block. If the adapter is retrained, the hash changes and the report shows which behaviour produced the findings. An operator can compare two reports without guessing which model was loaded.

## Dependency review

A pull request that adds a package answers four questions: what does it replace, who maintains it, how many transitive packages does it bring, and what happens if it disappears? A package that saves ten lines but adds a network-facing parser is rejected. Security-relevant parsing uses a small, pinned library rather than a hand-written parser only when the library has a clear provenance.

## Rules

- No runtime download of models, adapters, or packages.
- No unverified GGUF or adapter is loaded.
- No secret in a checksum manifest or build log.
- A dependency update is reviewed with the same severity as a code change.
- A hash mismatch is a blocker, not a warning.
- The corpus revision is part of the report attribution.
- An artifact with unknown provenance is not used in a demo.
