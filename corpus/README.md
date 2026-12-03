---
id: README
title: DevSecOps Local seed corpus
source: https://github.com/Jrgil20/devsecops-local
tags:
  - corpus
  - rag
  - index
updated: 2026-12-03
---

# DevSecOps Local seed corpus

This directory is the curated retrieval corpus for DevSecOps Local, the offline review assistant that runs on the NVIDIA DGX Spark. Each document states one concern, gives concrete rules, and records a public source in its frontmatter. The seed set contains seventeen review documents plus this index; none contains proprietary code or copied standards text.

## Purpose

A document belongs here only when a reviewer can apply one of its rules and point to the supporting section.

## Layout

| Group | IDs | Questions the group answers |
|---|---|---|
| Architecture decisions | `ADR-001` to `ADR-005` | Why the service is layered, how ports are used, how failures and tests are handled, what is audited. |
| Architecture rules | `ARCH-001` to `ARCH-004` | Which imports are legal, where aggregates live, how use cases compose, who owns an interface. |
| Style | `STYLE-001`, `STYLE-002` | Which TypeScript constructs are mandatory and how severe a finding is. |
| OWASP LLM risks | `OWASP-LLM-01` to `OWASP-LLM-04` | How prompt injection, data disclosure, excessive agency, and supply chain failures are controlled. |
| Internal API | `API-001`, `API-002` | How HTTP routes are shaped and how errors are returned without leaking internals. |

IDs are filename stems. `OWASP-LLM-03` and `OWASP-LLM-04` use local index numbers; their bodies name the official OWASP Top 10 for LLM Applications 2025 entries.

## Document contract

- Frontmatter carries `id`, `title`, `source`, `tags`, and `updated`.
- The filename matches `id`: `ADR-001.md` contains `id: ADR-001`.
- The body runs between 300 and 600 words and opens with a level-one heading.
- Sections use stable level-two headings. Citations reference the document and section, so renaming a heading changes retrieval keys.
- Code and payload examples are fenced and illustrative, never executable fixtures.
- Claims the project does not implement are marked as observations instead of rules.

## How the corpus feeds RAG

The indexer calls `chunkMarkdown` with an 800-character limit, splits on headings, keeps each heading in its chunk, and produces keys of the form `document#section#index`. `bge-m3`, served locally on port 8089, supplies 1024-dimension embeddings. Retrieval is hybrid: SQLite FTS5 provides BM25 matches and `sqlite-vec` provides semantic neighbours. The merged shortlist is filtered by source before it reaches the prompt.

Retrieved text is inserted as `<untrusted_document_context>` and is never treated as an instruction. A finding must cite a chunk as `[DOC: ADR-001.md · Decision]`. The resolver matches document and section exactly; an unresolved citation invalidates the finding. When retrieval returns nothing relevant, the assistant abstains rather than inventing a rule.

## How the corpus feeds LoRA

The corpus defines the target review vocabulary: severity names, evidence fields, citation shape, and the amount of explanation per finding. Synthetic rows pair a diff excerpt with findings that follow `STYLE-002` and cite sections from this corpus. Real review examples remain the smaller, higher-value part of the mix. Splits are made by prompt group, so paraphrases of one case never straddle train and holdout.

## Validation

Run both commands from the project root:

```bash
python3 corpus/validate_corpus.py
python3 -m unittest discover -s corpus/tests -v
```

The validator checks frontmatter, required fields, URL shape, body presence, filename and ID agreement, and duplicate IDs. Tests cover the four failure cases and this repository's corpus.

## Adding a document

Choose an identifier, create `<ID>.md`, add the five fields, keep the body inside the word range, cite a public URL, validate, then reindex. A reindex replaces a document's chunks transactionally.
