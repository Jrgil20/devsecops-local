---
id: ARCH-004
title: Dependency inversion in practice
source: https://martinfowler.com/articles/dipInTheWild.html
tags:
  - architecture
  - dependency-inversion
  - ports
updated: 2026-12-03
---

# Dependency inversion in practice

## What inversion means here

Dependency inversion is not dependency injection. Injection supplies collaborators; inversion decides who owns the abstraction. The high-level policy declares what it needs, and the low-level detail conforms to that declaration. The compile-time dependency points at the policy, not at the detail.

A useful test: if the model server, the SQLite index, and the Docker sandbox were replaced tomorrow, which files would change? Only adapters, the composition root, and their tests.

## Boundaries worth inverting

| Boundary | Why it varies | Port owner |
|---|---|---|
| Local model | Model, quantization, and server can change | Application |
| Embeddings | Dimension and provider can change | Application |
| Retrieval index | FTS5, vector, or a remote service | Application |
| Tool execution | Docker, bubblewrap, or a test double | Application |
| Audit sink | File, database, or collector | Application |
| Clock | Tests need fixed time | Application |
| Filesystem reads | Sandboxing and offline fixtures | Application |

Not everything needs a port. Value objects, pure algorithms, and stable standard-library calls stay concrete. Wrapping `JSON.stringify` in an interface adds noise without adding a seam.

## Rules

1. The consumer owns the interface. A model adapter does not publish an interface that the application must adopt.
2. Keep the interface minimal. If a use case reads one method, the port has one method.
3. The port speaks project language. No HTTP response object, SQL row, or SDK option bag crosses it.
4. Adapters translate failures. A transport timeout becomes `model_timeout`; it does not escape as a vendor exception.
5. Inject through constructors. No global registry, no mutable singleton, no import-time side effect that opens a connection.
6. Wire concrete implementations only in the composition root. The root is allowed to know every adapter; nothing else is.
7. Test with a fake that implements the port and a contract test that both fake and real adapter pass.
8. Do not invert a stable in-process helper just to increase a mock count. An abstraction with no plausible second implementation and no isolation benefit is ceremony.

## Example

A domain service that stamps findings must not call `new Date()` directly:

```ts
export interface Clock {
  now(): Date;
}
```

```ts
export class FindingFactory {
  constructor(private readonly clock: Clock) {}

  create(input: FindingInput): Finding {
    return { ...input, createdAt: this.clock.now().toISOString() };
  }
}
```

A test supplies a fixed clock and asserts an exact timestamp. Production supplies `SystemClock`. The domain still owns the rule; only the source of time is inverted.

## Pitfalls

- **Leaky abstraction:** the port returns a vendor type with a different name. Callers still depend on the vendor shape.
- **Generic repository:** `Repository<T>` hides the two queries the domain actually needs and invites query objects into the application.
- **Port per class:** one interface for every class inflates wiring and makes navigation harder without improving substitution.
- **Async mismatch:** a synchronous port hides a network call, so callers cannot see where latency and cancellation occur.
- **Hidden default:** an optional dependency with a production default inside the use case defeats injection and makes tests use the network.

## Consequences

The application can be exercised offline, adapters are replaceable, and policy files stay small. The price is explicit wiring, mapping code, and consumer-owned interfaces. The alternative, policy importing infrastructure, is the failure this architecture prevents.
