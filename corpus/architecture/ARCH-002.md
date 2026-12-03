---
id: ARCH-002
title: Domain boundaries and aggregates
source: https://martinfowler.com/bliki/DDD_Aggregate.html
tags:
  - architecture
  - ddd
  - aggregates
updated: 2026-12-03
---

# Domain boundaries and aggregates

## Bounded contexts

The service has four bounded contexts. Each owns its language and its consistency rules; none reaches into another context's objects.

| Context | Owns | Does not own |
|---|---|---|
| Review | Review case, diff snapshot, findings, severity decisions | Corpus text, tool process details |
| Corpus | Documents, sections, chunks, citations, index version | Review severity, report layout |
| Policy and tools | Allowlist, command decisions, tool executions, audit events | Model prompts, finding prose |
| Reporting | Report assembly, export format, attribution hashes | Review state transitions, index internals |

A context communicates with another through an identifier or a small value object. Passing a live entity across a boundary couples two transaction models and lets one context mutate another's invariants.

## Aggregates

### ReviewCase

The aggregate root is `ReviewCase`. It holds the diff snapshot hash, the current status, and its findings.

- Status moves `queued → running → completed` or `queued → running → failed`. No transition goes backward.
- A finding cannot exist without a severity, a location, and a citation or an explicit `observation` marker.
- A completed case has at least one finding or an explicit `no_findings` result.
- Findings are added through the root; callers do not mutate the internal collection.

### CorpusDocument

`CorpusDocument` holds the document id, source URL, checksum, and sections. Reindexing builds a new version and swaps it atomically. A chunk never points to a document version that is no longer active.

### ToolInvocation

`ToolInvocation` is an append-only record of a proposed or executed command. It holds the policy decision, the redacted arguments, and the result. It is never edited; a retry is a new invocation with a new sequence number.

### ReviewReport

`ReviewReport` is an immutable export assembled from a completed `ReviewCase`, the corpus version, the model identity, and the audit range. Regenerating a report from the same inputs must produce the same attribution fields, even if prose formatting changes.

## Rules

1. One transaction changes one aggregate. A use case that needs to update a review and an index version coordinates two transactions and records the outcome.
2. Reference other aggregates by id. `Citation` stores `documentId` and `section`, not a `CorpusDocument` object.
3. Invariants are enforced in constructors or factory functions. A public mutable field that can break an invariant is a defect.
4. Aggregate boundaries follow transaction boundaries, not database tables. A table may store several value objects from one aggregate.
5. Domain events are facts in past tense, such as `ReviewCompleted` or `CitationRejected`. They are not commands.
6. Cross-context queries go through a read port. A reporting query may join projections; it may not reuse domain entities as a reporting model.

## Example

```ts
// Rejected: a finding holds a live corpus entity.
interface Finding {
  readonly citation: CorpusDocument;
}

// Accepted: the finding holds the identifiers the report needs.
interface Citation {
  readonly documentId: string;
  readonly section: string;
}
```

The report resolves the citation through `CorpusIndex` and marks the finding invalid when resolution fails. This keeps the review aggregate small and lets the corpus reindex without rewriting findings.
