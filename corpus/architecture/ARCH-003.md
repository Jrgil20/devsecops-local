---
id: ARCH-003
title: Use-case composition and orchestration
source: https://martinfowler.com/eaaCatalog/serviceLayer.html
tags:
  - architecture
  - use-cases
  - orchestration
updated: 2026-12-03
---

# Use-case composition and orchestration

## Shape

A use case is one business action with an explicit input, an explicit output, and a `Result` failure type. It lives in `application` and receives its collaborators through a constructor. It does not know about HTTP, SSE, a CLI flag, or an HTML template.

```ts
export interface ReviewPullRequestInput {
  readonly diffPath: string;
  readonly idempotencyKey: string;
  readonly maxFindings: number;
}

export class ReviewPullRequest {
  constructor(
    private readonly diffs: DiffLoader,
    private readonly redactor: SecretRedactor,
    private readonly corpus: CorpusIndex,
    private readonly model: ModelGateway,
    private readonly tools: ToolRunner,
    private readonly audit: AuditSink,
    private readonly clock: Clock,
  ) {}

  async execute(input: ReviewPullRequestInput): Promise<Result<ReviewReport, ReviewFailure>> {
    // Orchestration only; policy lives in the domain.
  }
}
```

## Review sequence

1. Validate the path against the workspace root and enforce the line budget.
2. Load the diff as untrusted data and compute its hash.
3. Redact secrets and minimise absolute paths before any prompt is built.
4. Retrieve corpus chunks for the changed files and stated concerns.
5. Assemble the prompt from the diff, retrieved context, and a fixed instruction block.
6. Call the model with a timeout and validate the response against the finding schema.
7. Resolve every citation against the active index; drop findings whose citation does not resolve.
8. Apply severity policy and deduplicate findings by location and rule.
9. Persist the completed case, append audit events, and return the report.

The budget is explicit: 90 seconds at p95 for a 300-line diff, one schema retry, at most eight tool iterations, and a hard input cap. A use case that cannot finish inside the budget returns a timeout failure instead of a partial report presented as complete.

## Rules

1. One use case per business action. `ReviewPullRequest` and `ReindexCorpus` are separate; they do not share a transaction.
2. Routes parse, validate, and map. They do not retrieve context, retry a model, or decide severity.
3. Dependencies are constructor parameters. No module-level adapter, no hidden `import` of a concrete client, no service locator.
4. Do not hold a database write transaction open while waiting for the model. Persist after the result is validated.
5. Propagate cancellation and deadlines through every port call. A timeout in the use case must stop the model and tool work, not only the outer request.
6. Retries are explicit and bounded. A malformed model response gets one repair attempt; a policy denial is never retried.
7. A failed step records a failure code and the audit range. It does not fabricate a finding or silently return an empty report.
8. `idempotencyKey` maps repeated submissions to the same review. A duplicate returns the existing report instead of running the model again.

## Composition root

The process entry point builds adapters, injects them into use cases, and registers routes. The mock profile swaps the model, embeddings, and tool runner for fakes; nothing in `application` changes. This is the only place where a concrete class name from `infrastructure` appears.

## Consequences

Use cases are readable as a sequence of business steps, and each step is testable with a fake. The orchestration module becomes the place where budgets and failure policy are visible, which is exactly where reviewers need to look. The cost is a longer constructor and more small types. That is preferable to a route handler that hides the review pipeline inside framework callbacks.
