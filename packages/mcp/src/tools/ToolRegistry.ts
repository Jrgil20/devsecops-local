import {
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve as resolvePath } from "node:path";

import type { CommandRequest, ICommandPolicy } from "@devsecops/core";

import { PathGuard, isWithin } from "../guard/PathGuard.js";

const MAX_READ_BYTES = 65_536;
const DEFAULT_LIST_LIMIT = 200;

export interface ObjectSchema {
  readonly type: "object";
  readonly properties: Readonly<Record<string, JsonSchema>>;
  readonly required?: readonly string[];
  readonly additionalProperties: false;
}

export interface StringSchema {
  readonly type: "string";
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly pattern?: string;
}

export interface IntegerSchema {
  readonly type: "integer";
  readonly minimum?: number;
  readonly maximum?: number;
}

export interface ArraySchema {
  readonly type: "array";
  readonly items: JsonSchema;
  readonly maxItems?: number;
}

export type JsonSchema = ObjectSchema | StringSchema | IntegerSchema | ArraySchema;

export interface ToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: ObjectSchema;
}

export interface ToolTextContent {
  readonly type: "text";
  readonly text: string;
}

export interface ToolResult {
  readonly content: readonly ToolTextContent[];
  readonly isError?: boolean;
}

export interface CommandExecutionInput {
  readonly bin: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly timeoutMs: number;
}

export interface CommandExecution {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

/** Injected by the sandbox adapter; the registry never spawns processes itself. */
export type CommandRunner = (input: CommandExecutionInput) => CommandExecution;

export interface CveQuery {
  readonly package: string;
  readonly version: string;
}

export interface CveAdvisory {
  readonly id: string;
  readonly package: string;
  readonly affected: string;
  readonly severity: "low" | "moderate" | "high" | "critical";
  readonly summary: string;
}

/** Local, offline advisory store (SQLite adapter in the composition root). */
export interface ICveDatabase {
  lookup(query: CveQuery): readonly CveAdvisory[];
}

export interface ToolRegistryOptions {
  readonly root: string;
  readonly policy: ICommandPolicy;
  readonly commandRunner?: CommandRunner;
  readonly cveDatabase?: ICveDatabase;
}

interface ToolOutcome {
  readonly text: string;
  readonly isError: boolean;
}

type ToolHandler = (args: Readonly<Record<string, unknown>>) => ToolOutcome;

interface RegisteredTool {
  readonly schema: ObjectSchema;
  readonly handler: ToolHandler;
}

const REPO_LIST_SCHEMA: ObjectSchema = {
  type: "object",
  properties: {
    path: { type: "string", minLength: 1, maxLength: 1024 },
    limit: { type: "integer", minimum: 1, maximum: 200 },
  },
  additionalProperties: false,
};

const REPO_READ_SCHEMA: ObjectSchema = {
  type: "object",
  properties: {
    path: { type: "string", minLength: 1, maxLength: 1024 },
  },
  required: ["path"],
  additionalProperties: false,
};

const CHECKS_RUN_SCHEMA: ObjectSchema = {
  type: "object",
  properties: {
    check: { type: "string", minLength: 1, maxLength: 64 },
    args: {
      type: "array",
      items: { type: "string", maxLength: 1024 },
      maxItems: 64,
    },
  },
  required: ["check"],
  additionalProperties: false,
};

const CVE_LOOKUP_SCHEMA: ObjectSchema = {
  type: "object",
  properties: {
    package: { type: "string", minLength: 1, maxLength: 214 },
    version: { type: "string", minLength: 1, maxLength: 64 },
  },
  required: ["package", "version"],
  additionalProperties: false,
};

const REPORT_CREATE_SCHEMA: ObjectSchema = {
  type: "object",
  properties: {
    id: {
      type: "string",
      minLength: 1,
      maxLength: 64,
      pattern: "^[a-z0-9][a-z0-9-]{0,63}$",
    },
    title: { type: "string", minLength: 1, maxLength: 200, pattern: "^[^\\r\\n]+$" },
    body: { type: "string", minLength: 1, maxLength: 100_000 },
    report: { type: "string", minLength: 1, maxLength: 1024, pattern: "^[^\\r\\n]+$" },
  },
  required: ["id", "title", "body"],
  additionalProperties: false,
};

const REPO_LIST: ToolDefinition = {
  name: "repo.list",
  description:
    "List directory entries inside the workspace root. Paths are confined to the workspace.",
  inputSchema: REPO_LIST_SCHEMA,
};

const REPO_READ: ToolDefinition = {
  name: "repo.read",
  description:
    "Read a UTF-8 text file inside the workspace root. Rejects escapes, symlinks leaving the root and files over 64 KiB.",
  inputSchema: REPO_READ_SCHEMA,
};

const CHECKS_RUN: ToolDefinition = {
  name: "checks.run",
  description:
    "Run a command declared in the allowlist, inside the sandboxed runner. Deny by default; the timeout comes from the allowlist.",
  inputSchema: CHECKS_RUN_SCHEMA,
};

const CVE_LOOKUP: ToolDefinition = {
  name: "cve.lookup",
  description:
    "Look up advisories for a package and version in the local offline CVE database.",
  inputSchema: CVE_LOOKUP_SCHEMA,
};

const REPORT_CREATE: ToolDefinition = {
  name: "report.create",
  description:
    "Create issues/<id>.md inside the workspace. The only write tool and it cannot leave issues/.",
  inputSchema: REPORT_CREATE_SCHEMA,
};

const DEFINITIONS: readonly ToolDefinition[] = [
  REPO_LIST,
  REPO_READ,
  CHECKS_RUN,
  CVE_LOOKUP,
  REPORT_CREATE,
];

/**
 * MCP tool surface. Every failure path (unknown tool, invalid arguments,
 * policy denial, handler error) is returned as `isError: true`, never thrown.
 */
export class ToolRegistry {
  readonly definitions: readonly ToolDefinition[];

  private readonly root: string;
  private readonly policy: ICommandPolicy;
  private readonly commandRunner: CommandRunner | undefined;
  private readonly cveDatabase: ICveDatabase | undefined;
  private readonly tools: ReadonlyMap<string, RegisteredTool>;

  constructor(options: ToolRegistryOptions) {
    this.root = resolvePath(options.root);
    this.policy = options.policy;
    this.commandRunner = options.commandRunner;
    this.cveDatabase = options.cveDatabase;
    this.definitions = DEFINITIONS;
    this.tools = new Map<string, RegisteredTool>([
      [
        REPO_LIST.name,
        { schema: REPO_LIST.inputSchema, handler: (args) => this.handleRepoList(args) },
      ],
      [
        REPO_READ.name,
        { schema: REPO_READ.inputSchema, handler: (args) => this.handleRepoRead(args) },
      ],
      [
        CHECKS_RUN.name,
        { schema: CHECKS_RUN.inputSchema, handler: (args) => this.handleChecksRun(args) },
      ],
      [
        CVE_LOOKUP.name,
        { schema: CVE_LOOKUP.inputSchema, handler: (args) => this.handleCveLookup(args) },
      ],
      [
        REPORT_CREATE.name,
        { schema: REPORT_CREATE.inputSchema, handler: (args) => this.handleReportCreate(args) },
      ],
    ]);
  }

  execute(name: string, args: unknown): ToolResult {
    const tool = this.tools.get(name);
    if (tool === undefined) {
      return errorResult(`unknown tool: ${name}`);
    }

    const record = asRecord(args);
    if (record === undefined) {
      return errorResult(`invalid arguments for ${name}: expected an object`);
    }

    const errors = validateSchema(tool.schema, record);
    if (errors.length > 0) {
      return errorResult(`invalid arguments for ${name}: ${errors.join("; ")}`);
    }

    try {
      const outcome = tool.handler(record);
      const content: readonly ToolTextContent[] = [{ type: "text", text: outcome.text }];
      return outcome.isError ? { isError: true, content } : { content };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "unexpected failure";
      return errorResult(`tool ${name} failed: ${message}`);
    }
  }

  private handleRepoList(args: Readonly<Record<string, unknown>>): ToolOutcome {
    const pathValue = args["path"];
    const requested = typeof pathValue === "string" ? pathValue : ".";
    const limitValue = args["limit"];
    const limit = typeof limitValue === "number" ? limitValue : DEFAULT_LIST_LIMIT;

    const resolved = PathGuard.resolve(this.root, requested);
    if (!resolved.ok) {
      return failure(`repo.list: ${resolved.error.message}`);
    }

    try {
      if (!statSync(resolved.value).isDirectory()) {
        return failure("repo.list: path is not a directory");
      }
      const allEntries = readdirSync(resolved.value, { withFileTypes: true })
        .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
        .sort((left, right) => left.localeCompare(right));
      const entries = allEntries.slice(0, limit);
      return success(
        JSON.stringify(
          { path: requested, entries, truncated: entries.length < allEntries.length },
          null,
          2,
        ),
      );
    } catch {
      return failure("repo.list: cannot read the directory");
    }
  }

  private handleRepoRead(args: Readonly<Record<string, unknown>>): ToolOutcome {
    const requested = requireString(args, "path");

    const resolved = PathGuard.resolve(this.root, requested);
    if (!resolved.ok) {
      return failure(`repo.read: ${resolved.error.message}`);
    }

    try {
      const stats = statSync(resolved.value);
      if (!stats.isFile()) {
        return failure("repo.read: path is not a regular file");
      }
      if (stats.size > MAX_READ_BYTES) {
        return failure(`repo.read: file exceeds ${MAX_READ_BYTES} bytes`);
      }
      const buffer = readFileSync(resolved.value);
      if (buffer.includes(0)) {
        return failure("repo.read: binary file rejected");
      }
      return success(buffer.toString("utf8"));
    } catch {
      return failure("repo.read: cannot read the file");
    }
  }

  private handleChecksRun(args: Readonly<Record<string, unknown>>): ToolOutcome {
    const check = requireString(args, "check");
    const rawArgs = args["args"];
    const commandArgs = rawArgs === undefined ? [] : requireStringArray(rawArgs);

    const request: CommandRequest = { command: check, args: commandArgs, cwd: this.root };
    const decision = this.policy.evaluate(request);
    if (!decision.allowed) {
      return failure(`checks.run: policy denied: ${decision.reason}`);
    }

    if (this.commandRunner === undefined) {
      return failure("checks.run: no sandboxed command runner configured");
    }

    const execution = this.commandRunner({
      bin: decision.command,
      args: commandArgs,
      cwd: this.root,
      timeoutMs: decision.timeoutMs,
    });

    if (execution.timedOut) {
      return failure(`checks.run: command timed out after ${decision.timeoutMs} ms`);
    }

    return success(
      JSON.stringify(
        {
          check,
          bin: decision.command,
          args: commandArgs,
          exitCode: execution.exitCode,
          stdout: execution.stdout,
          stderr: execution.stderr,
        },
        null,
        2,
      ),
    );
  }

  private handleCveLookup(args: Readonly<Record<string, unknown>>): ToolOutcome {
    const pkg = requireString(args, "package");
    const version = requireString(args, "version");

    if (this.cveDatabase === undefined) {
      return failure("cve.lookup: local CVE database not configured");
    }

    const advisories = this.cveDatabase.lookup({ package: pkg, version });
    return success(JSON.stringify({ package: pkg, version, advisories }, null, 2));
  }

  private handleReportCreate(args: Readonly<Record<string, unknown>>): ToolOutcome {
    const id = requireString(args, "id");
    const title = requireString(args, "title");
    const body = requireString(args, "body");
    const report = optionalString(args, "report");

    const issuesDir = join(this.root, "issues");
    try {
      mkdirSync(issuesDir, { recursive: true });
    } catch {
      return failure("report.create: cannot create the issues directory");
    }

    let realRoot: string;
    let realIssues: string;
    try {
      realRoot = realpathSync(this.root);
      realIssues = realpathSync(issuesDir);
    } catch {
      return failure("report.create: workspace root is not accessible");
    }

    if (!isWithin(realRoot, realIssues)) {
      return failure("report.create: issues directory escapes the workspace root");
    }

    const target = join(realIssues, `${id}.md`);
    if (dirname(target) !== realIssues) {
      return failure("report.create: invalid report id");
    }

    const markdown = [
      "---",
      `id: ${quote(id)}`,
      `title: ${quote(title)}`,
      `created: ${quote(new Date().toISOString())}`,
      ...(report === undefined ? [] : [`report: ${quote(report)}`]),
      "---",
      "",
      body,
      "",
    ].join("\n");

    try {
      writeFileSync(target, markdown, { encoding: "utf8", flag: "wx" });
    } catch (error: unknown) {
      if (hasErrorCode(error, "EEXIST")) {
        return failure(`report.create: report already exists: issues/${id}.md`);
      }
      return failure("report.create: cannot write the report");
    }

    return success(
      JSON.stringify(
        { path: `issues/${id}.md`, bytes: Buffer.byteLength(markdown, "utf8") },
        null,
        2,
      ),
    );
  }
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return undefined;
  }
  return value as Readonly<Record<string, unknown>>;
}

function validateSchema(
  schema: JsonSchema,
  value: unknown,
  path = "$",
): readonly string[] {
  switch (schema.type) {
    case "object": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return [`${path}: expected object`];
      }
      const record = value as Readonly<Record<string, unknown>>;
      const errors: string[] = [];

      for (const key of schema.required ?? []) {
        if (!Object.hasOwn(record, key)) {
          errors.push(`${path}.${key}: required`);
        }
      }
      for (const [key, propertySchema] of Object.entries(schema.properties)) {
        if (Object.hasOwn(record, key)) {
          errors.push(...validateSchema(propertySchema, record[key], `${path}.${key}`));
        }
      }
      for (const key of Object.keys(record)) {
        if (!Object.hasOwn(schema.properties, key)) {
          errors.push(`${path}.${key}: unexpected property`);
        }
      }

      return errors;
    }
    case "string": {
      if (typeof value !== "string") {
        return [`${path}: expected string`];
      }
      const errors: string[] = [];
      if (schema.minLength !== undefined && value.length < schema.minLength) {
        errors.push(`${path}: shorter than ${schema.minLength}`);
      }
      if (schema.maxLength !== undefined && value.length > schema.maxLength) {
        errors.push(`${path}: longer than ${schema.maxLength}`);
      }
      if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) {
        errors.push(`${path}: does not match ${schema.pattern}`);
      }
      return errors;
    }
    case "integer": {
      if (typeof value !== "number" || !Number.isInteger(value)) {
        return [`${path}: expected integer`];
      }
      const errors: string[] = [];
      if (schema.minimum !== undefined && value < schema.minimum) {
        errors.push(`${path}: lower than ${schema.minimum}`);
      }
      if (schema.maximum !== undefined && value > schema.maximum) {
        errors.push(`${path}: greater than ${schema.maximum}`);
      }
      return errors;
    }
    case "array": {
      if (!Array.isArray(value)) {
        return [`${path}: expected array`];
      }
      const errors: string[] = [];
      if (schema.maxItems !== undefined && value.length > schema.maxItems) {
        errors.push(`${path}: more than ${schema.maxItems} items`);
      }
      value.forEach((item, index) => {
        errors.push(...validateSchema(schema.items, item, `${path}[${index}]`));
      });
      return errors;
    }
    default:
      return [`${path}: unsupported schema`];
  }
}

function requireString(args: Readonly<Record<string, unknown>>, key: string): string {
  const value = args[key];
  if (typeof value !== "string") {
    throw new Error(`missing string argument: ${key}`);
  }
  return value;
}

function optionalString(
  args: Readonly<Record<string, unknown>>,
  key: string,
): string | undefined {
  const value = args[key];
  return typeof value === "string" ? value : undefined;
}

function requireStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) {
    throw new Error("expected array");
  }
  return value.map((item) => {
    if (typeof item !== "string") {
      throw new Error("expected array of strings");
    }
    return item;
  });
}

function quote(value: string): string {
  return `"${value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\r", "\\r")
    .replaceAll("\n", "\\n")}"`;
}

function hasErrorCode(error: unknown, code: string): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  return (error as { readonly code?: unknown }).code === code;
}

function success(text: string): ToolOutcome {
  return { text, isError: false };
}

function failure(text: string): ToolOutcome {
  return { text, isError: true };
}

function errorResult(text: string): ToolResult {
  return { isError: true, content: [{ type: "text", text }] };
}
