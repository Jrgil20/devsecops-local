import type { CommandRequest, ICommandPolicy, PolicyDecision } from "@devsecops/core";

/** Whether a command may receive arguments after its declared prefix. */
export type ExtraArgsMode = "none" | "relative-paths";

/**
 * Shape of a single `commands` entry in `security/allowlist.json`.
 * The policy never reads the file; the composition root loads and passes it.
 */
export interface AllowlistCommandConfig {
  readonly bin: string;
  readonly args: readonly string[];
  readonly timeout_ms: number;
  /**
   * `none` (default) requires an exact argument match. `relative-paths` only
   * accepts non-flag, relative, traversal-free arguments after the prefix.
   */
  readonly extra_args?: ExtraArgsMode;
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

interface NormalizedCommandConfig {
  readonly bin: string;
  readonly args: readonly string[];
  readonly timeoutMs: number;
  readonly extraArgs: ExtraArgsMode;
}

/**
 * Deny-by-default command policy backed by the versioned allowlist.
 * `request.command` is the allowlist key and `request.args` must match the
 * configured prefix exactly unless the entry opts into `relative-paths`.
 * Invalid entries are ignored (denied).
 */
export class AllowlistPolicy implements ICommandPolicy {
  private readonly commands: ReadonlyMap<string, NormalizedCommandConfig>;

  constructor(config: AllowlistConfig) {
    const commands = new Map<string, NormalizedCommandConfig>();
    const rawCommands: unknown = config.commands;

    if (typeof rawCommands !== "object" || rawCommands === null || Array.isArray(rawCommands)) {
      this.commands = commands;
      return;
    }

    for (const [name, raw] of Object.entries(
      rawCommands as Readonly<Record<string, unknown>>,
    )) {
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

    const extraArguments = request.args.slice(entry.args.length);

    if (entry.extraArgs === "none" && extraArguments.length > 0) {
      return {
        allowed: false,
        reason: `arguments must match the allowlist entry exactly for ${request.command}`,
      };
    }

    if (
      entry.extraArgs === "relative-paths" &&
      !extraArguments.every(isSafeRelativeArgument)
    ) {
      return {
        allowed: false,
        reason: `arguments after the allowlist prefix must be relative paths without flags or traversal for ${request.command}`,
      };
    }

    return { allowed: true, command: entry.bin, timeoutMs: entry.timeoutMs };
  }
}

function parseCommand(raw: unknown): NormalizedCommandConfig | undefined {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return undefined;
  }

  const record = raw as Readonly<Record<string, unknown>>;
  const bin = record["bin"];
  const args = record["args"];
  const timeoutMs = record["timeout_ms"];

  if (typeof bin !== "string" || bin.trim().length === 0) {
    return undefined;
  }
  if (!Array.isArray(args) || args.length === 0) {
    return undefined;
  }
  const parsedArgs: string[] = [];
  for (const arg of args as readonly unknown[]) {
    if (typeof arg !== "string") {
      return undefined;
    }
    parsedArgs.push(arg);
  }
  if (typeof timeoutMs !== "number" || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return undefined;
  }

  const extraArgs = record["extra_args"] ?? "none";
  if (extraArgs !== "none" && extraArgs !== "relative-paths") {
    return undefined;
  }

  return { bin, args: parsedArgs, timeoutMs, extraArgs };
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

function isSafeRelativeArgument(argument: string): boolean {
  if (argument.startsWith("-")) {
    return false;
  }
  if (argument.includes("\0")) {
    return false;
  }
  if (isAbsolutePath(argument)) {
    return false;
  }

  return !argument.split(/[\\/]+/).includes("..");
}

function isAbsolutePath(argument: string): boolean {
  if (argument.startsWith("/") || argument.startsWith("\\")) {
    return true;
  }

  // Windows drive letters (C:\ or C:/) are absolute even when running on POSIX.
  return /^[A-Za-z]:[\\/]/.test(argument);
}
