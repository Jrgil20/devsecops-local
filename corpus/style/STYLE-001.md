---
id: STYLE-001
title: Strict TypeScript conventions
source: https://www.typescriptlang.org/tsconfig/strict.html
tags:
  - style
  - typescript
  - esm
updated: 2026-12-03
---

# Strict TypeScript conventions

## Compiler baseline

Every package extends the repository `tsconfig.base.json`. The following options are non-negotiable; a package may add stricter checks but may not remove these.

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "verbatimModuleSyntax": true,
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "target": "ES2022"
  }
}
```

`strict` already enables `noImplicitAny`, `strictNullChecks`, and related checks. `noUncheckedIndexedAccess` makes array access return `T | undefined`; handle the empty case instead of asserting it away.

## Types

1. `any` is forbidden. At a boundary, accept `unknown`, validate it, and narrow with a type guard or schema parser.
2. A type assertion is not validation. `value as Finding` is allowed only after a checked predicate proves the shape.
3. The non-null assertion `!` is forbidden in production code. If a value cannot be absent, model that in the type.
4. Prefer discriminated unions to enums. They serialise predictably and force exhaustive handling.
5. Mark exported data contracts `readonly` and use `readonly T[]` for collections that must not be mutated.
6. Use `interface` for object contracts that may be implemented; use `type` for unions, intersections, and aliases.
7. Import types with `import type`. `verbatimModuleSyntax` keeps runtime imports explicit and prevents accidental cycles.
8. No default exports. Named exports make refactors and search predictable.

```ts
type ReviewStatus = "queued" | "running" | "completed" | "failed";

function assertNever(value: never): never {
  throw new Error(`unhandled status: ${String(value)}`);
}
```

## Naming

| Kind | Convention | Example |
|---|---|---|
| Type, interface, class | `PascalCase` | `ReviewCase` |
| Function, variable | `camelCase` | `resolveCitation` |
| Module constant | `UPPER_SNAKE_CASE` | `MAX_DIFF_LINES` |
| Boolean | `is`, `has`, `can`, `should` prefix | `isRetryable` |
| File | Match the main export | `HybridIndex.ts`, `chunking.ts` |

Do not prefix interfaces with `I`. Do not encode the layer in a type name; `ReviewCase` belongs to the domain because of its behaviour, not because it is called `DomainReviewCase`.

## Modules and async

- Packages are ESM (`"type": "module"`). Relative imports include the `.js` extension because Node resolves the emitted file, not the source file.
- `require`, `module.exports`, and `__dirname` are unavailable. Use `import.meta.dirname` on Node 22 or `fileURLToPath(import.meta.url)`.
- Exported functions declare their return type. Inferred local types are fine.
- Never leave a floating promise. Await it, return it, or attach an explicit error handler before `void`.
- Bound concurrency. `Promise.all` over an unbounded repository list can exhaust memory; use a fixed-size batch.
- Prefer an options object over three or more positional parameters, especially booleans.

## Boundaries

A function that reads JSON, HTTP, a file, or model output returns `unknown` until validated. Validation produces a typed value or a `Result` failure. Casting at the boundary moves the failure to a later line and loses the input that caused it.

## Example

```ts
// Rejected
const finding = JSON.parse(raw) as Finding;
console.log(finding.severity.toUpperCase());

// Accepted
const parsed: unknown = JSON.parse(raw);
const finding = Finding.parse(parsed);
if (!finding.ok) return finding;
console.log(finding.value.severity.toUpperCase());
```

A lint rule rejects explicit `any`, non-null assertions, and default exports. Review treats a new `any` at a trust boundary as a major finding because it disables the checks the rest of the design relies on.
