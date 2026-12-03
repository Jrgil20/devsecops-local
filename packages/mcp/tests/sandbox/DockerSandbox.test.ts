import { constants } from "node:os";

import { describe, expect, it } from "vitest";

import {
  DEFAULT_SANDBOX_IMAGE,
  DockerSandbox,
  SANDBOX_TIMEOUT_EXIT_CODE,
} from "../../src/sandbox/DockerSandbox.js";
import type {
  SandboxSpawn,
  SandboxSpawnOptions,
  SandboxSpawnResult,
} from "../../src/sandbox/DockerSandbox.js";
import type { CommandExecutionInput, CommandRunner } from "../../src/tools/ToolRegistry.js";

const WORKSPACE = "/tmp/devsecops-workspace";

interface SpawnCall {
  readonly command: string;
  readonly args: readonly string[];
  readonly options: SandboxSpawnOptions;
}

interface SpawnFixture {
  readonly calls: SpawnCall[];
  readonly spawn: SandboxSpawn;
  setResult(result: SandboxSpawnResult): void;
}

function createFixture(initial: SandboxSpawnResult): SpawnFixture {
  const calls: SpawnCall[] = [];
  let result = initial;

  return {
    calls,
    spawn: (command, args, options) => {
      calls.push({ command, args: [...args], options });
      return result;
    },
    setResult: (next) => {
      result = next;
    },
  };
}

function successResult(): SandboxSpawnResult {
  return { status: 0, stdout: "", stderr: "", signal: null };
}

function timeoutError(): Error {
  return Object.assign(new Error("spawnSync docker ETIMEDOUT"), { code: "ETIMEDOUT" });
}

function request(overrides: Partial<CommandExecutionInput> = {}): CommandExecutionInput {
  return {
    bin: "git",
    args: ["diff", "--no-ext-diff", "--no-color", "--"],
    cwd: WORKSPACE,
    timeoutMs: 15_000,
    ...overrides,
  };
}

function firstCall(fixture: SpawnFixture): SpawnCall {
  const call = fixture.calls[0];
  if (call === undefined) {
    throw new Error("expected one spawn call");
  }
  return call;
}

function expectFlagValue(argv: readonly string[], flag: string, value: string): void {
  const index = argv.indexOf(flag);
  expect(index).toBeGreaterThanOrEqual(0);
  expect(argv[index + 1]).toBe(value);
}

describe("DockerSandbox", () => {
  it("runs docker with every isolation flag and the read-only workspace mount", () => {
    const fixture = createFixture(successResult());
    const sandbox = new DockerSandbox({ workspaceRoot: WORKSPACE, spawn: fixture.spawn });

    sandbox.run(request());

    const argv = firstCall(fixture).args;
    expect(argv[0]).toBe("run");
    expect(argv).toContain("--rm");
    expect(argv).toContain("--read-only");
    expectFlagValue(argv, "--network", "none");
    expectFlagValue(argv, "--user", "65534:65534");
    expectFlagValue(argv, "--cpus", "1");
    expectFlagValue(argv, "--memory", "512m");
    expectFlagValue(argv, "--pids-limit", "128");
    expectFlagValue(argv, "-v", `${WORKSPACE}:/workspace:ro`);
    expectFlagValue(argv, "-w", "/workspace");
  });

  it("places the image, binary and arguments after the mount options", () => {
    const fixture = createFixture(successResult());
    const sandbox = new DockerSandbox({ workspaceRoot: WORKSPACE, spawn: fixture.spawn });

    sandbox.run(request({ bin: "pnpm", args: ["exec", "eslint", "."] }));

    const argv = firstCall(fixture).args;
    expect(argv.slice(-5)).toEqual([
      DEFAULT_SANDBOX_IMAGE,
      "pnpm",
      "exec",
      "eslint",
      ".",
    ]);
    expect(argv.at(-6)).toBe("/workspace");
  });

  it("uses a custom image when one is configured", () => {
    const fixture = createFixture(successResult());
    const sandbox = new DockerSandbox({
      workspaceRoot: WORKSPACE,
      image: "registry.local/devsecops/sandbox:1.2.3",
      spawn: fixture.spawn,
    });

    sandbox.run(request());

    const argv = firstCall(fixture).args;
    const imageIndex = argv.indexOf("registry.local/devsecops/sandbox:1.2.3");
    expect(imageIndex).toBeGreaterThan(argv.indexOf("/workspace"));
    expect(argv).not.toContain(DEFAULT_SANDBOX_IMAGE);
  });

  it("passes an argv array to spawn with the shell disabled and the request timeout", () => {
    const fixture = createFixture(successResult());
    const sandbox = new DockerSandbox({ workspaceRoot: WORKSPACE, spawn: fixture.spawn });

    sandbox.run(request({ timeoutMs: 12_345 }));

    const call = firstCall(fixture);
    expect(call.command).toBe("docker");
    expect(Array.isArray(call.args)).toBe(true);
    expect(call.args.every((arg) => typeof arg === "string")).toBe(true);
    expect(call.options.shell).toBe(false);
    expect(call.options.encoding).toBe("utf8");
    expect(call.options.timeout).toBe(12_345);
  });

  it("keeps shell metacharacters inside a single argv element", () => {
    const hostile = "file; rm -rf / && echo $(id)";
    const fixture = createFixture(successResult());
    const sandbox = new DockerSandbox({ workspaceRoot: WORKSPACE, spawn: fixture.spawn });

    sandbox.run(request({ args: ["diff", "--", hostile] }));

    const call = firstCall(fixture);
    expect(call.args).toContain(hostile);
    expect(call.args.at(-1)).toBe(hostile);
    expect(call.args.at(-2)).toBe("--");
    expect(call.options.shell).toBe(false);
  });

  it("maps exit code, stdout and stderr from the process", () => {
    const fixture = createFixture({
      status: 2,
      stdout: "2 files changed\n",
      stderr: "fatal: not a git repository\n",
      signal: null,
    });
    const sandbox = new DockerSandbox({ workspaceRoot: WORKSPACE, spawn: fixture.spawn });

    const execution = sandbox.run(request());

    expect(execution).toEqual({
      exitCode: 2,
      stdout: "2 files changed\n",
      stderr: "fatal: not a git repository\n",
      timedOut: false,
    });
  });

  it("maps a timeout with a signal to timedOut and the signal number", () => {
    const fixture = createFixture({
      status: null,
      stdout: "",
      stderr: "",
      signal: "SIGTERM",
      error: timeoutError(),
    });
    const sandbox = new DockerSandbox({ workspaceRoot: WORKSPACE, spawn: fixture.spawn });

    const execution = sandbox.run(request());

    expect(execution.timedOut).toBe(true);
    expect(execution.exitCode).toBe(constants.signals["SIGTERM"]);
  });

  it("maps a timeout without a signal to exit code 124", () => {
    const fixture = createFixture({
      status: null,
      stdout: "",
      stderr: "",
      signal: null,
      error: timeoutError(),
    });
    const sandbox = new DockerSandbox({ workspaceRoot: WORKSPACE, spawn: fixture.spawn });

    const execution = sandbox.run(request());

    expect(execution.timedOut).toBe(true);
    expect(execution.exitCode).toBe(SANDBOX_TIMEOUT_EXIT_CODE);
    expect(SANDBOX_TIMEOUT_EXIT_CODE).toBe(124);
  });

  it("does not report a timeout for an ordinary terminated process", () => {
    const fixture = createFixture({
      status: null,
      stdout: "",
      stderr: "",
      signal: "SIGKILL",
    });
    const sandbox = new DockerSandbox({ workspaceRoot: WORKSPACE, spawn: fixture.spawn });

    const execution = sandbox.run(request());

    expect(execution.timedOut).toBe(false);
    expect(execution.exitCode).toBe(constants.signals["SIGKILL"]);
  });

  it("surfaces a spawn failure through stderr without inventing an exit code", () => {
    const fixture = createFixture({
      status: null,
      stdout: "",
      stderr: "",
      signal: null,
      error: new Error("spawn docker ENOENT"),
    });
    const sandbox = new DockerSandbox({ workspaceRoot: WORKSPACE, spawn: fixture.spawn });

    const execution = sandbox.run(request());

    expect(execution).toEqual({
      exitCode: null,
      stdout: "",
      stderr: "spawn docker ENOENT",
      timedOut: false,
    });
  });

  it("falls back to the constructor timeout when the request timeout is invalid", () => {
    const fixture = createFixture(successResult());
    const sandbox = new DockerSandbox({
      workspaceRoot: WORKSPACE,
      spawn: fixture.spawn,
      timeoutMs: 7_500,
    });

    sandbox.run(request({ timeoutMs: 0 }));

    expect(firstCall(fixture).options.timeout).toBe(7_500);
  });

  it("exposes a CommandRunner-compatible runner property", () => {
    const fixture = createFixture(successResult());
    const sandbox = new DockerSandbox({ workspaceRoot: WORKSPACE, spawn: fixture.spawn });
    const runner: CommandRunner = sandbox.runner;

    const execution = runner(request());

    expect(execution.exitCode).toBe(0);
    expect(fixture.calls).toHaveLength(1);
  });

  it.each(["", "   ", "relative/workspace", "./workspace"])(
    "rejects workspace root %j before spawning",
    (workspaceRoot) => {
      const fixture = createFixture(successResult());

      expect(
        () => new DockerSandbox({ workspaceRoot, spawn: fixture.spawn }),
      ).toThrow(TypeError);
      expect(fixture.calls).toHaveLength(0);
    },
  );
});
