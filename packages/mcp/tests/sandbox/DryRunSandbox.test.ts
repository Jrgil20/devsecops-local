import { describe, expect, it } from "vitest";

import { DryRunSandbox } from "../../src/sandbox/DryRunSandbox.js";
import type { CommandExecutionInput, CommandRunner } from "../../src/tools/ToolRegistry.js";

const WORKSPACE = "/tmp/devsecops-workspace";

function request(overrides: Partial<CommandExecutionInput> = {}): CommandExecutionInput {
  return {
    bin: "semgrep",
    args: ["--config", "security/semgrep.yml", "--error"],
    cwd: WORKSPACE,
    timeoutMs: 60_000,
    ...overrides,
  };
}

describe("DryRunSandbox", () => {
  it("returns a successful empty execution by default", () => {
    const sandbox = new DryRunSandbox();

    expect(sandbox.run(request())).toEqual({
      exitCode: 0,
      stdout: "",
      stderr: "",
      timedOut: false,
    });
  });

  it("returns the configured execution exactly", () => {
    const sandbox = new DryRunSandbox({
      exitCode: 1,
      stdout: "1 finding\n",
      stderr: "rule matched\n",
      timedOut: true,
    });

    expect(sandbox.run(request())).toEqual({
      exitCode: 1,
      stdout: "1 finding\n",
      stderr: "rule matched\n",
      timedOut: true,
    });
  });

  it("is deterministic across identical calls", () => {
    const sandbox = new DryRunSandbox({ exitCode: 3, stdout: "fixed\n", stderr: "fixed\n" });

    const first = sandbox.run(request());
    const second = sandbox.run(request());

    expect(second).toEqual(first);
    expect(sandbox.callCount).toBe(2);
  });

  it("records each call with a snapshot of its arguments", () => {
    const sandbox = new DryRunSandbox();
    const args = ["diff", "--", "file.ts"];

    sandbox.run(request({ args }));
    args.push("--cached");

    expect(sandbox.calls).toHaveLength(1);
    expect(sandbox.calls[0]).toEqual({
      bin: "semgrep",
      args: ["diff", "--", "file.ts"],
      cwd: WORKSPACE,
      timeoutMs: 60_000,
    });
  });

  it("exposes a CommandRunner-compatible runner property", () => {
    const sandbox = new DryRunSandbox({ stdout: "ok\n" });
    const runner: CommandRunner = sandbox.runner;

    const execution = runner(request({ bin: "tsc", args: ["--noEmit"] }));

    expect(execution).toEqual({ exitCode: 0, stdout: "ok\n", stderr: "", timedOut: false });
    expect(sandbox.callCount).toBe(1);
    expect(sandbox.calls[0]?.bin).toBe("tsc");
  });

  it("clears recorded calls on reset", () => {
    const sandbox = new DryRunSandbox();

    sandbox.run(request());
    sandbox.reset();

    expect(sandbox.callCount).toBe(0);
    expect(sandbox.calls).toEqual([]);
  });
});
