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
      extra_args: "relative-paths",
    },
    "tsc-noemit": {
      bin: "pnpm",
      args: ["exec", "tsc", "--noEmit"],
      timeout_ms: 60000,
      extra_args: "none",
    },
    eslint: {
      bin: "pnpm",
      args: ["exec", "eslint", "--max-warnings=0", "."],
      timeout_ms: 60000,
      extra_args: "none",
    },
    semgrep: {
      bin: "semgrep",
      args: ["--config", "security/semgrep.yml", "--error", "--no-git-ignore"],
      timeout_ms: 60000,
      extra_args: "none",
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

  it("denies flags appended after a valid relative-paths prefix", () => {
    const policy = new AllowlistPolicy(CONFIG);

    const appendedFlags = [
      ["diff", "--no-ext-diff", "--no-color", "--", "src/index.ts", "--output-file", "leak.txt"],
      ["diff", "--no-ext-diff", "--no-color", "--", "-c", "core.pager=less"],
      ["diff", "--no-ext-diff", "--no-color", "--", "--config", "evil.cfg"],
    ];

    for (const args of appendedFlags) {
      expectDenied(policy.evaluate({ command: "git-diff", args, cwd: CWD }));
    }
  });

  it("denies traversal, absolute paths and NUL bytes after a valid prefix", () => {
    const policy = new AllowlistPolicy(CONFIG);

    const unsafePaths = [
      "../outside.txt",
      "src/../../outside.txt",
      "src\\..\\..\\outside.txt",
      "/etc/passwd",
      "\\etc\\passwd",
      "C:\\Windows\\system.ini",
      "src/\0index.ts",
    ];

    for (const unsafePath of unsafePaths) {
      expectDenied(
        policy.evaluate({
          command: "git-diff",
          args: ["diff", "--no-ext-diff", "--no-color", "--", unsafePath],
          cwd: CWD,
        }),
      );
    }
  });

  it("requires an exact match when extra_args is none", () => {
    const policy = new AllowlistPolicy(CONFIG);

    const exact = policy.evaluate({
      command: "tsc-noemit",
      args: ["exec", "tsc", "--noEmit"],
      cwd: CWD,
    });
    const extra = policy.evaluate({
      command: "tsc-noemit",
      args: ["exec", "tsc", "--noEmit", "--outDir", "dist"],
      cwd: CWD,
    });

    expect(exact.allowed).toBe(true);
    expectDenied(extra);
  });

  it("denies appended flags for every command whose extra_args is none", () => {
    const policy = new AllowlistPolicy(CONFIG);

    const attempts = [
      {
        command: "tsc-noemit",
        args: ["exec", "tsc", "--noEmit", "--config", "evil.json"],
      },
      {
        command: "eslint",
        args: ["exec", "eslint", "--max-warnings=0", ".", "--output-file", "leak.txt"],
      },
      {
        command: "eslint",
        args: ["exec", "eslint", "--max-warnings=0", ".", "-c", "evil.cjs"],
      },
      {
        command: "semgrep",
        args: ["--config", "security/semgrep.yml", "--error", "--no-git-ignore", "--config", "evil.yml"],
      },
    ];

    for (const attempt of attempts) {
      expectDenied(policy.evaluate({ ...attempt, cwd: CWD }));
    }
  });

  it("defaults extra_args to none when the entry omits it", () => {
    const policy = new AllowlistPolicy({
      commands: {
        "tsc-noemit": {
          bin: "pnpm",
          args: ["exec", "tsc", "--noEmit"],
          timeout_ms: 60000,
        },
      },
    });

    const exact = policy.evaluate({
      command: "tsc-noemit",
      args: ["exec", "tsc", "--noEmit"],
      cwd: CWD,
    });
    const extra = policy.evaluate({
      command: "tsc-noemit",
      args: ["exec", "tsc", "--noEmit", "--pretty", "false"],
      cwd: CWD,
    });

    expect(exact.allowed).toBe(true);
    expectDenied(extra);
  });

  it("denies an entry with an unrecognized extra_args mode", () => {
    const policy = new AllowlistPolicy({
      commands: {
        broken: {
          bin: "git",
          args: ["diff"],
          timeout_ms: 1000,
          extra_args: "everything" as never,
        },
      },
    });

    expectDenied(policy.evaluate({ command: "broken", args: ["diff"], cwd: CWD }));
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
