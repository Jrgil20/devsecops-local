---
id: ARCH-001
title: The dependency rule across layers
source: https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html
tags:
  - architecture
  - dependency-rule
  - imports
updated: 2026-12-03
---

# The dependency rule across layers

## Principle

Source code dependencies point inward, toward the code that changes least. The domain holds review policy; the application holds use-case orchestration; infrastructure and interfaces hold details that should be replaceable. A dependency that points outward makes a policy module know about a framework, a database, or a transport, and that knowledge is what turns a small change into a wide one.

This rule is about imports, not about runtime call flow. A route may call a use case, and a use case may call an adapter through a port; the compile-time dependency still points inward because the port belongs to the application.

## Allowed edges

| From | To | Allowed |
|---|---|---|
| `domain` | `domain` | Yes |
| `application` | `domain`, `application` | Yes |
| `infrastructure` | `domain`, `application` | Yes |
| `interfaces` | `application`, `domain` | Yes |
| `domain` | `application` | No |
| `domain` | `infrastructure`, `interfaces` | No |
| `application` | `infrastructure`, `interfaces` | No |
| any layer | a cycle back to itself | No |

`infrastructure` may import `application` because it implements application ports. `interfaces` may import `application` because it invokes use cases. Neither direction grants `application` the right to import them back.

## Rules

1. A domain module imports only other domain modules and the TypeScript standard library. No Fastify, no SQLite driver, no Docker client, no HTTP types.
2. Application code receives collaborators through constructor parameters typed as ports. It never imports a class from `infrastructure`.
3. A transport DTO is mapped to an application input at the route. A Fastify request, a multipart file object, or an SSE reply object never enters a use case.
4. A persistence row is mapped to a domain value inside the adapter. A database row type never becomes a domain entity.
5. Shared utilities live in the layer that owns the rule. A generic `utils` package becomes an unowned dependency path and is not allowed.
6. Cyclic imports are forbidden even inside a layer. Split the module or move the shared type to a smaller file.
7. The layer names are enforced by tooling, not by folder aesthetics. Renaming a folder does not create a boundary.

## Violation example

```ts
// domain/review/Finding.ts — rejected
import type { FastifyRequest } from "fastify";

export function findingFromRequest(request: FastifyRequest): Finding {
  return { message: request.body.message, severity: "major" };
}
```

The domain now depends on the HTTP framework and on a body shape it does not own. The fix is to map in the route and pass a plain input:

```ts
// interfaces/http/mapFinding.ts
const input: FindingInput = { message: String(body.message) };
const finding = Finding.create(input);
```

## Enforcement

A dependency-cruiser configuration runs in CI with one rule per forbidden edge. The rule names match this document so a failure points to a section a reviewer can read. Reviewers also check the Mermaid architecture diagram: a new arrow from `application` to `infrastructure` is a finding even when the import check is bypassed by a dynamic import.

An exception is not an inline `eslint-disable`. It requires an ADR that names the dependency, the reason, and the exit condition. Without that record, the finding is a blocker when the dependency carries security or data consequences, and a major otherwise.
