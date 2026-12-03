import { spawnSync } from "node:child_process";
import { constants } from "node:os";
import { isAbsolute } from "node:path";

import type {
  CommandExecution,
  CommandExecutionInput,
  CommandRunner,
} from "../tools/ToolRegistry.js";

export const DEFAULT_SANDBOX_IMAGE = "devsecops-sandbox:latest";
export const SANDBOX_TIMEOUT_EXIT_CODE = 124;

const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_OUTPUT_BYTES = 65_536;
const SANDBOX_USER = "65534:65534";
const SANDBOX_CPUS = "1";
const SANDBOX_MEMORY = "512m";
const SANDBOX_PIDS_LIMIT = "128";
const CONTAINER_WORKDIR = "/workspace";

export interface SandboxSpawnOptions {
  readonly encoding: "utf8";
  readonly maxBuffer: number;
  readonly shell: false;
  readonly timeout: number;
}

export interface SandboxSpawnResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly signal?: NodeJS.Signals | null;
  readonly error?: Error;
}

/**
 * Injectable process spawner, shaped like `child_process.spawnSync` with UTF-8
 * output. Tests pass a fake; the default wraps the real `spawnSync`.
 */
export type SandboxSpawn = (
  command: string,
  args: readonly string[],
  options: SandboxSpawnOptions,
) => SandboxSpawnResult;

export interface DockerSandboxOptions {
  /** Absolute host directory mounted read-only at `/workspace`. */
  readonly workspaceRoot: string;
  /** Container image; defaults to `devsecops-sandbox:latest`. */
  readonly image?: string;
  /** Test seam; defaults to `node:child_process.spawnSync`. */
  readonly spawn?: SandboxSpawn;
  /** Fallback when a request carries no positive finite timeout. */
  readonly timeoutMs?: number;
}

const defaultSpawn: SandboxSpawn = (command, args, options) => {
  const result = spawnSync(command, args, options);
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    signal: result.signal,
    ...(result.error === undefined ? {} : { error: result.error }),
  };
};

/**
 * `CommandRunner` backed by Docker. Each execution is a fresh container with
 * no network, a read-only workspace mount, a non-root user and CPU, memory,
 * pids and time limits. The command is always passed as an argv array; no
 * shell string is built or evaluated.
 */
export class DockerSandbox {
  /** Bound runner for `ToolRegistryOptions.commandRunner`. */
  readonly runner: CommandRunner = (input) => this.run(input);

  private readonly workspaceRoot: string;
  private readonly image: string;
  private readonly spawn: SandboxSpawn;
  private readonly timeoutMs: number;

  constructor(options: DockerSandboxOptions) {
    if (options.workspaceRoot.trim().length === 0) {
      throw new TypeError("workspaceRoot must not be empty");
    }
    if (!isAbsolute(options.workspaceRoot)) {
      throw new TypeError(
        `workspaceRoot must be an absolute path: ${options.workspaceRoot}`,
      );
    }

    this.workspaceRoot = options.workspaceRoot;
    this.image = options.image ?? DEFAULT_SANDBOX_IMAGE;
    this.spawn = options.spawn ?? defaultSpawn;
    this.timeoutMs = normalizeTimeout(options.timeoutMs, DEFAULT_TIMEOUT_MS);
  }

  run(input: CommandExecutionInput): CommandExecution {
    const timeoutMs = normalizeTimeout(input.timeoutMs, this.timeoutMs);
    const result = this.spawn("docker", this.buildArgs(input), {
      encoding: "utf8",
      maxBuffer: MAX_OUTPUT_BYTES,
      shell: false,
      timeout: timeoutMs,
    });

    const timedOut = hasErrorCode(result.error, "ETIMEDOUT");

    return {
      exitCode: resolveExitCode(result, timedOut),
      stdout: result.stdout,
      stderr: resolveStderr(result),
      timedOut,
    };
  }

  private buildArgs(input: CommandExecutionInput): readonly string[] {
    return [
      "run",
      "--rm",
      "--network",
      "none",
      "--read-only",
      "--user",
      SANDBOX_USER,
      "--cpus",
      SANDBOX_CPUS,
      "--memory",
      SANDBOX_MEMORY,
      "--pids-limit",
      SANDBOX_PIDS_LIMIT,
      "-v",
      `${this.workspaceRoot}:${CONTAINER_WORKDIR}:ro`,
      "-w",
      CONTAINER_WORKDIR,
      this.image,
      input.bin,
      ...input.args,
    ];
  }
}

function normalizeTimeout(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return Math.floor(value);
}

function hasErrorCode(error: unknown, code: string): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  return (error as { readonly code?: unknown }).code === code;
}

function resolveExitCode(
  result: SandboxSpawnResult,
  timedOut: boolean,
): number | null {
  if (result.status !== null) {
    return result.status;
  }

  const signalNumber = signalToNumber(result.signal ?? null);
  if (signalNumber !== null) {
    return signalNumber;
  }

  return timedOut ? SANDBOX_TIMEOUT_EXIT_CODE : null;
}

function signalToNumber(signal: NodeJS.Signals | null): number | null {
  if (signal === null) {
    return null;
  }
  return constants.signals[signal] ?? null;
}

function resolveStderr(result: SandboxSpawnResult): string {
  const error = result.error;
  if (
    error !== undefined &&
    !hasErrorCode(error, "ETIMEDOUT") &&
    result.stderr.length === 0
  ) {
    return error.message;
  }
  return result.stderr;
}
