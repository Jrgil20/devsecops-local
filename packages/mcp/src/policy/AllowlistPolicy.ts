import type { CommandRequest, ICommandPolicy, PolicyDecision } from "@devsecops/core";

/**
 * Shape of a single `commands` entry in `security/allowlist.json`.
 * The policy never reads the file; the composition root loads and passes it.
 */
export interface AllowlistCommandConfig {
  readonly bin: string;
  readonly args: readonly string[];
  readonly timeout_ms: number;
}

/**
 * Shape of `security/allowlist.json`. Only `commands` influences decisions:
 * an entry is allowed solely because it is declared, so the default is deny.
 */
export interface AllowlistConfig {
  readonly version?: number;
  readonly default?: string;
  readonly sandbox?: Readonly<Record<string, unknown>>;
  readonly env?: Readonly<Record<string, unknown>>;
  readonly commands: Readonly<Record<string, AllowlistCommandConfig>>;
}

/**
 * Deny-by-default command policy backed by the versioned allowlist.
 * `request.command` is the allowlist key and `request.args` must start with
 * the configured argument prefix. Invalid entries are ignored (denied).
 */
export class AllowlistPolicy implements ICommandPolicy {
  private readonly commands: ReadonlyMap<string, AllowlistCommandConfig>;

  constructor(config: AllowlistConfig) {
    const commands = new Map<string, AllowlistCommandConfig>();
    for (const [name, raw] of Object.entries(config.commands)) {
      if (name.trim().length === 0) {
        continue;
      }
      const entry = parseCommand(raw);
      if (entry !== undefined) {
        commands.set(name, entry);
      }
    }
    this.commands = commands;
  }

  evaluate(request: CommandRequest): PolicyDecision {
    const entry = this.commands.get(request.command);
    if (entry === undefined) {
      return { allowed: false, reason: `command not in allowlist: ${request.command}` };
    }

    if (!startsWithPrefix(request.args, entry.args)) {
      return {
        allowed: false,
        reason: `arguments do not match the allowlist prefix for ${request.command}`,
      };
    }

    return { allowed: true, command: entry.bin, timeoutMs: entry.timeout_ms };
  }
}

function parseCommand(raw: AllowlistCommandConfig): AllowlistCommandConfig | undefined {
  if (typeof raw.bin !== "string" || raw.bin.trim().length === 0) {
    return undefined;
  }
  if (!Array.isArray(raw.args) || raw.args.length === 0) {
    return undefined;
  }
  if (!raw.args.every((arg) => typeof arg === "string")) {
    return undefined;
  }
  if (typeof raw.timeout_ms !== "number" || !Number.isFinite(raw.timeout_ms) || raw.timeout_ms <= 0) {
    return undefined;
  }

  return { bin: raw.bin, args: [...raw.args], timeout_ms: raw.timeout_ms };
}

function startsWithPrefix(candidate: readonly string[], prefix: readonly string[]): boolean {
  if (candidate.length < prefix.length) {
    return false;
  }

  for (let index = 0; index < prefix.length; index += 1) {
    if (candidate[index] !== prefix[index]) {
      return false;
    }
  }

  return true;
}
