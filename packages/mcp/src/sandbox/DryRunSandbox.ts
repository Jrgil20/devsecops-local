import type {
  CommandExecution,
  CommandExecutionInput,
  CommandRunner,
} from "../tools/ToolRegistry.js";

export interface DryRunSandboxOptions {
  readonly exitCode?: number;
  readonly stdout?: string;
  readonly stderr?: string;
  readonly timedOut?: boolean;
}

/**
 * Deterministic `CommandRunner` for tests and `--mock` flows. It never spawns
 * a process: it returns the configured execution and records every request.
 */
export class DryRunSandbox {
  /** Bound runner for `ToolRegistryOptions.commandRunner`. */
  readonly runner: CommandRunner = (input) => this.run(input);

  private readonly result: CommandExecution;
  private readonly recorded: CommandExecutionInput[] = [];

  constructor(options: DryRunSandboxOptions = {}) {
    this.result = Object.freeze({
      exitCode: options.exitCode ?? 0,
      stdout: options.stdout ?? "",
      stderr: options.stderr ?? "",
      timedOut: options.timedOut ?? false,
    });
  }

  /** Snapshot of every execution request, in call order. */
  get calls(): readonly CommandExecutionInput[] {
    return [...this.recorded];
  }

  get callCount(): number {
    return this.recorded.length;
  }

  run(input: CommandExecutionInput): CommandExecution {
    this.recorded.push({
      bin: input.bin,
      args: [...input.args],
      cwd: input.cwd,
      timeoutMs: input.timeoutMs,
    });
    return this.result;
  }

  reset(): void {
    this.recorded.length = 0;
  }
}
