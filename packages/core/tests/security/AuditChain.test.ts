import { describe, expect, it } from "vitest";

import type { AuditEntry, AuditEntryInput } from "../../src/application/ports.js";
import { AuditChain } from "../../src/security/AuditChain.js";

const FIXED_NOW = new Date("2026-12-03T15:00:00.000Z");
const fixedClock = (): Date => FIXED_NOW;

function input(overrides: Partial<AuditEntryInput> = {}): AuditEntryInput {
  return {
    caseId: "case-01",
    tool: "checks.run",
    argsRedacted: { command: "tsc-noemit", path: "src/" },
    result: "ok",
    decision: "allow",
    ...overrides,
  };
}

function mutableEntries(log: AuditChain): AuditEntry[] {
  return log.entries as AuditEntry[];
}

describe("AuditChain", () => {
  it("starts at seq 1 with GENESIS and links each entry", async () => {
    const log = new AuditChain({ now: fixedClock });

    const first = await log.append(input());
    const second = await log.append(input({ tool: "report.create", decision: "deny", result: "blocked" }));

    expect(first.seq).toBe(1);
    expect(first.prevHash).toBe("GENESIS");
    expect(first.hash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(first.ts).toBe("2026-12-03T15:00:00.000Z");

    expect(second.seq).toBe(2);
    expect(second.prevHash).toBe(first.hash);
    expect(log.entries).toHaveLength(2);
    expect(await log.verify()).toBe(true);
  });

  it("keeps a valid chain for one hundred calls", async () => {
    const log = new AuditChain();

    for (let index = 0; index < 100; index += 1) {
      await log.append(input({ caseId: `case-${index}` }));
    }

    expect(log.entries).toHaveLength(100);
    expect(log.entries[99]?.seq).toBe(100);
    expect(await log.verify()).toBe(true);
  });

  it("canonicalizes object keys before hashing", async () => {
    const left = new AuditChain({ now: fixedClock });
    const right = new AuditChain({ now: fixedClock });

    await left.append(input({ argsRedacted: { alpha: 1, beta: { zeta: 2, eta: 3 } } }));
    await right.append(input({ argsRedacted: { beta: { eta: 3, zeta: 2 }, alpha: 1 } }));

    expect(left.entries[0]?.hash).toBe(right.entries[0]?.hash);
  });

  it("detects a tampered result value", async () => {
    const log = new AuditChain();
    await log.append(input());
    await log.append(input({ tool: "repo.read" }));
    await log.append(input({ tool: "cve.lookup" }));

    const entries = mutableEntries(log);
    const target = entries[1];
    expect(target).toBeDefined();
    if (target === undefined) {
      return;
    }
    entries[1] = { ...target, result: "error" };

    expect(await log.verify()).toBe(false);
  });

  it("detects a deleted intermediate entry", async () => {
    const log = new AuditChain();
    await log.append(input());
    await log.append(input({ tool: "repo.read" }));
    await log.append(input({ tool: "cve.lookup" }));

    mutableEntries(log).splice(1, 1);

    expect(log.entries).toHaveLength(2);
    expect(await log.verify()).toBe(false);
  });

  it("detects a rewritten prevHash", async () => {
    const log = new AuditChain();
    await log.append(input());
    await log.append(input({ tool: "repo.read" }));

    const entries = mutableEntries(log);
    const target = entries[1];
    expect(target).toBeDefined();
    if (target === undefined) {
      return;
    }
    entries[1] = { ...target, prevHash: "GENESIS" };

    expect(await log.verify()).toBe(false);
  });
});
