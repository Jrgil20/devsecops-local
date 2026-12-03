import { describe, expect, it } from "vitest";

import type { PolicyDecision } from "@devsecops/core";

import { AllowlistPolicy, type AllowlistConfig } from "../../src/policy/AllowlistPolicy.js";

const CWD = "/workspace";

const CONFIG: AllowlistConfig = {
  version: 1,
  default: "deny",
  commands: {
    "git-diff": {
      bin: "git",
      args: ["diff", "--no-ext-diff", "--no-color", "--"],
      timeout_ms: 15000,
    },
    "tsc-noemit": {
      bin: "pnpm",
      args: ["exec", "tsc", "--noEmit"],
      timeout_ms: 60000,
    },
  },
};

function expectDenied(decision: PolicyDecision): string {
  expect(decision.allowed).toBe(false);
  if (decision.allowed) {
    throw new Error("expected a denial");
  }
  expect(decision.reason.length).toBeGreaterThan(0);
  return decision.reason;
}

describe("AllowlistPolicy", () => {
  it("denies by default when the allowlist is empty", () => {
    const policy = new AllowlistPolicy({ commands: {} });

    const decision = policy.evaluate({
      command: "git-diff",
      args: ["diff", "--no-ext-diff", "--no-color", "--"],
      cwd: CWD,
    });

    expectDenied(decision);
  });

  it("denies a command that is not in the allowlist", () => {
    const policy = new AllowlistPolicy(CONFIG);

    const decision = policy.evaluate({ command: "rm", args: ["-rf", "/"], cwd: CWD });

    const reason = expectDenied(decision);
    expect(reason).toContain("rm");
  });

  it("allows the exact configured arguments", () => {
    const policy = new AllowlistPolicy(CONFIG);

    const decision = policy.evaluate({
      command: "git-diff",
      args: ["diff", "--no-ext-diff", "--no-color", "--"],
      cwd: CWD,
    });

    expect(decision.allowed).toBe(true);
    if (!decision.allowed) {
      throw new Error("expected an allow decision");
    }
    expect(decision.command).toBe("git");
    expect(decision.timeoutMs).toBe(15000);
  });

  it("allows trailing arguments after the configured prefix", () => {
    const policy = new AllowlistPolicy(CONFIG);

    const decision = policy.evaluate({
      command: "git-diff",
      args: ["diff", "--no-ext-diff", "--no-color", "--", "src/index.ts"],
      cwd: CWD,
    });

    expect(decision.allowed).toBe(true);
  });

  it("rejects extra arguments inserted before or inside the configured prefix", () => {
    const policy = new AllowlistPolicy(CONFIG);

    const beforePrefix = policy.evaluate({
      command: "git-diff",
      args: ["--no-pager", "diff", "--no-ext-diff", "--no-color", "--"],
      cwd: CWD,
    });
    const insidePrefix = policy.evaluate({
      command: "git-diff",
      args: ["diff", "--no-ext-diff", "--no-color", "--stat", "--"],
      cwd: CWD,
    });

    expectDenied(beforePrefix);
    expectDenied(insidePrefix);
  });

  it("rejects a divergent subcommand with the same allowlist key", () => {
    const policy = new AllowlistPolicy(CONFIG);

    const decision = policy.evaluate({ command: "git-diff", args: ["push"], cwd: CWD });

    expectDenied(decision);
  });

  it("rejects a shorter argument list than the configured prefix", () => {
    const policy = new AllowlistPolicy(CONFIG);

    const decision = policy.evaluate({
      command: "git-diff",
      args: ["diff", "--no-ext-diff"],
      cwd: CWD,
    });

    expectDenied(decision);
  });

  it("denies inherited object properties used as command keys", () => {
    const policy = new AllowlistPolicy(CONFIG);
    const inherited = Object.prototype.toString.name;

    const decision = policy.evaluate({ command: inherited, args: [], cwd: CWD });

    expectDenied(decision);
  });

  it("denies an allowlist entry whose prefix would accept arbitrary arguments", () => {
    const policy = new AllowlistPolicy({
      commands: {
        dangerous: { bin: "sh", args: [], timeout_ms: 1000 },
      },
    });

    const decision = policy.evaluate({ command: "dangerous", args: ["-c", "rm -rf /"], cwd: CWD });

    expectDenied(decision);
  });

  it("denies an allowlist entry with a non-positive timeout", () => {
    const policy = new AllowlistPolicy({
      commands: {
        broken: { bin: "git", args: ["diff"], timeout_ms: 0 },
      },
    });

    const decision = policy.evaluate({ command: "broken", args: ["diff"], cwd: CWD });

    expectDenied(decision);
  });
});
