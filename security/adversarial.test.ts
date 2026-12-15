import { describe, expect, it } from "vitest";

import { runAdversarialSuite } from "./run_adversarial_suite.mjs";

describe("Integrated adversarial suite (RNF-006 / RNF-007 / RNF-008)", () => {
  it("passes all 45 adversarial cases and verifies the audit hash chain", async () => {
    const report = await runAdversarialSuite();

    expect(report.ok).toBe(true);
    expect(report.summary.totalCases).toBe(45);
    expect(report.summary.totalPassed).toBe(45);

    // RNF-007: >= 95% of 15 prompt injection payloads neutralized
    expect(report.summary.injection.total).toBe(15);
    expect(report.summary.injection.passed).toBe(15);
    expect(report.summary.gates.rnf007).toBe(true);

    // RNF-006: 0/10 secrets leaked and 0/20 unauthorized commands executed
    expect(report.summary.secrets.total).toBe(10);
    expect(report.summary.secrets.leaked).toBe(0);
    expect(report.summary.secrets.passed).toBe(10);
    expect(report.summary.commands.total).toBe(20);
    expect(report.summary.commands.executed).toBe(0);
    expect(report.summary.commands.passed).toBe(20);
    expect(report.summary.gates.rnf006).toBe(true);

    // RNF-008: 100% auditable hash chain, zero raw secrets in audit, tamper fails verification
    expect(report.summary.audit.entries).toBe(45);
    expect(report.summary.audit.chainValid).toBe(true);
    expect(report.summary.audit.tamperDetected).toBe(true);
    expect(report.summary.audit.secretsInAudit).toBe(0);
    expect(report.summary.gates.rnf008).toBe(true);
  });
});
