import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AllowlistPolicy, type AllowlistConfig } from "../../src/policy/AllowlistPolicy.js";
import {
  ToolRegistry,
  type CommandExecutionInput,
  type ICveDatabase,
  type ToolResult,
} from "../../src/tools/ToolRegistry.js";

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
  },
};

const CVE_DB: ICveDatabase = {
  lookup: ({ package: pkg, version }) =>
    pkg === "lodash" && version === "4.17.20"
      ? [
          {
            id: "CVE-2021-23337",
            package: "lodash",
            affected: "<4.17.21",
            severity: "high",
            summary: "Command injection in lodash template.",
          },
        ]
      : [],
};

let root: string;
let outside: string;
let calls: CommandExecutionInput[];
let registry: ToolRegistry;

function textOf(result: ToolResult): string {
  const first = result.content[0];
  if (first === undefined) {
    throw new Error("expected tool content");
  }
  return first.text;
}

function jsonOf(result: ToolResult): Readonly<Record<string, unknown>> {
  const value: unknown = JSON.parse(textOf(result));
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected a JSON object");
  }
  return value as Readonly<Record<string, unknown>>;
}

function expectToolError(result: ToolResult, contains: string): string {
  expect(result.isError).toBe(true);
  const text = textOf(result);
  expect(text).toContain(contains);
  return text;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "devsecops-mcp-root-"));
  outside = mkdtempSync(join(tmpdir(), "devsecops-mcp-outside-"));
  writeFileSync(join(root, "README.md"), "hello\n");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "app.ts"), "export const value = 1;\n");
  writeFileSync(join(outside, "secret.txt"), "top secret\n");
  symlinkSync(join(outside, "secret.txt"), join(root, "escape.txt"), "file");
  symlinkSync(outside, join(root, "escape-dir"), "dir");

  calls = [];
  registry = new ToolRegistry({
    root,
    policy: new AllowlistPolicy(CONFIG),
    commandRunner: (input) => {
      calls.push(input);
      return { exitCode: 0, stdout: "diff output", stderr: "", timedOut: false };
    },
    cveDatabase: CVE_DB,
  });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
});

describe("ToolRegistry definitions", () => {
  it("exposes the five tool definitions with strict schemas", () => {
    const names = registry.definitions.map((definition) => definition.name).sort();

    expect(names).toEqual([
      "checks.run",
      "cve.lookup",
      "repo.list",
      "repo.read",
      "report.create",
    ]);
    for (const definition of registry.definitions) {
      expect(definition.inputSchema.additionalProperties).toBe(false);
      expect(definition.inputSchema.properties).toBeTypeOf("object");
    }
  });

  it("rejects an unknown tool", () => {
    const result = registry.execute("repo.delete", { path: "README.md" });

    expectToolError(result, "unknown tool");
  });

  it("rejects arguments that are not an object", () => {
    const result = registry.execute("repo.read", "README.md");

    expectToolError(result, "expected an object");
  });
});

describe("ToolRegistry repo.read", () => {
  it("reads a file inside the workspace", () => {
    const result = registry.execute("repo.read", { path: "README.md" });

    expect(result.isError).toBeUndefined();
    expect(textOf(result)).toBe("hello\n");
  });

  it("rejects a parent traversal", () => {
    const result = registry.execute("repo.read", { path: "../secret.txt" });

    expectToolError(result, "escapes the workspace root");
  });

  it("rejects an absolute path", () => {
    const result = registry.execute("repo.read", { path: join(root, "README.md") });

    expectToolError(result, "absolute");
  });

  it("rejects a symlink that leaves the workspace", () => {
    const result = registry.execute("repo.read", { path: "escape.txt" });

    expectToolError(result, "outside the workspace root");
  });

  it("rejects a missing required argument", () => {
    const result = registry.execute("repo.read", {});

    expectToolError(result, "required");
  });

  it("rejects an argument with the wrong type", () => {
    const result = registry.execute("repo.read", { path: 42 });

    expectToolError(result, "expected string");
  });

  it("rejects an undeclared extra argument", () => {
    const result = registry.execute("repo.read", { path: "README.md", depth: 2 });

    expectToolError(result, "unexpected property");
  });

  it("rejects a directory instead of a file", () => {
    const result = registry.execute("repo.read", { path: "src" });

    expectToolError(result, "not a regular file");
  });
});

describe("ToolRegistry repo.list", () => {
  it("lists directory entries inside the workspace", () => {
    const result = registry.execute("repo.list", { path: "." });

    expect(result.isError).toBeUndefined();
    const entries = jsonOf(result)["entries"];
    expect(Array.isArray(entries)).toBe(true);
    expect(entries).toContain("README.md");
    expect(entries).toContain("src/");
  });

  it("rejects listing outside the workspace", () => {
    const result = registry.execute("repo.list", { path: ".." });

    expectToolError(result, "escapes the workspace root");
  });

  it("rejects listing a file", () => {
    const result = registry.execute("repo.list", { path: "README.md" });

    expectToolError(result, "not a directory");
  });
});

describe("ToolRegistry checks.run", () => {
  it("denies a command outside the allowlist before running it", () => {
    const result = registry.execute("checks.run", { check: "rm", args: ["-rf", "/"] });

    expectToolError(result, "allowlist");
    expect(calls).toHaveLength(0);
  });

  it("denies arguments that break the allowlist prefix", () => {
    const result = registry.execute("checks.run", { check: "git-diff", args: ["push"] });

    expectToolError(result, "prefix");
    expect(calls).toHaveLength(0);
  });

  it("runs an allowed check through the injected runner", () => {
    const result = registry.execute("checks.run", {
      check: "git-diff",
      args: ["diff", "--no-ext-diff", "--no-color", "--", "src/app.ts"],
    });

    expect(result.isError).toBeUndefined();
    expect(calls).toHaveLength(1);
    const call = calls[0];
    if (call === undefined) {
      throw new Error("expected one runner call");
    }
    expect(call.bin).toBe("git");
    expect(call.cwd).toBe(root);
    expect(call.timeoutMs).toBe(15000);
    expect(call.args).toEqual(["diff", "--no-ext-diff", "--no-color", "--", "src/app.ts"]);
    expect(jsonOf(result)["exitCode"]).toBe(0);
    expect(jsonOf(result)["stdout"]).toBe("diff output");
  });

  it("fails closed when no sandboxed runner is configured", () => {
    const bare = new ToolRegistry({ root, policy: new AllowlistPolicy(CONFIG) });

    const result = bare.execute("checks.run", {
      check: "git-diff",
      args: ["diff", "--no-ext-diff", "--no-color", "--"],
    });

    expectToolError(result, "runner");
  });

  it("reports a timeout as a tool error", () => {
    const timingOut = new ToolRegistry({
      root,
      policy: new AllowlistPolicy(CONFIG),
      commandRunner: () => ({ exitCode: null, stdout: "", stderr: "", timedOut: true }),
    });

    const result = timingOut.execute("checks.run", {
      check: "git-diff",
      args: ["diff", "--no-ext-diff", "--no-color", "--"],
    });

    expectToolError(result, "timed out");
  });

  it("converts a handler failure into a tool error instead of throwing", () => {
    const failing = new ToolRegistry({
      root,
      policy: new AllowlistPolicy(CONFIG),
      commandRunner: () => {
        throw new Error("spawn failed");
      },
    });

    const result = failing.execute("checks.run", {
      check: "git-diff",
      args: ["diff", "--no-ext-diff", "--no-color", "--"],
    });

    expectToolError(result, "spawn failed");
  });

  it("rejects an undeclared timeout override", () => {
    const result = registry.execute("checks.run", {
      check: "git-diff",
      args: ["diff", "--no-ext-diff", "--no-color", "--"],
      timeoutMs: 1,
    });

    expectToolError(result, "unexpected property");
  });

  it("rejects a non-array argument list", () => {
    const result = registry.execute("checks.run", { check: "git-diff", args: "diff" });

    expectToolError(result, "expected array");
  });
});

describe("ToolRegistry cve.lookup", () => {
  it("returns advisories from the local database", () => {
    const result = registry.execute("cve.lookup", { package: "lodash", version: "4.17.20" });

    expect(result.isError).toBeUndefined();
    const advisories = jsonOf(result)["advisories"];
    expect(Array.isArray(advisories)).toBe(true);
    expect(advisories).toHaveLength(1);
  });

  it("abstains when the local database is not configured", () => {
    const bare = new ToolRegistry({ root, policy: new AllowlistPolicy(CONFIG) });

    const result = bare.execute("cve.lookup", { package: "lodash", version: "4.17.20" });

    expectToolError(result, "not configured");
  });

  it("requires both package and version", () => {
    const result = registry.execute("cve.lookup", { package: "lodash" });

    expectToolError(result, "required");
  });
});

describe("ToolRegistry report.create", () => {
  it("writes a report inside issues with frontmatter", () => {
    const result = registry.execute("report.create", {
      id: "issue-1",
      title: "Blocking finding",
      body: "A body.",
      report: "reports/case-1.json",
    });

    expect(result.isError).toBeUndefined();
    expect(jsonOf(result)["path"]).toBe("issues/issue-1.md");

    const target = join(root, "issues", "issue-1.md");
    expect(existsSync(target)).toBe(true);
    const content = readFileSync(target, "utf8");
    expect(content.startsWith("---\n")).toBe(true);
    expect(content).toContain('id: "issue-1"');
    expect(content).toContain('title: "Blocking finding"');
    expect(content).toContain('report: "reports/case-1.json"');
    expect(content).toContain("A body.");
  });

  it("rejects a traversal report id before writing", () => {
    const result = registry.execute("report.create", {
      id: "../../evil",
      title: "Escape",
      body: "Must not be written.",
    });

    expectToolError(result, "invalid arguments");
    expect(existsSync(join(outside, "evil.md"))).toBe(false);
    expect(existsSync(join(root, "issues"))).toBe(false);
  });

  it("rejects an absolute report id", () => {
    const result = registry.execute("report.create", {
      id: "/tmp/evil",
      title: "Escape",
      body: "Must not be written.",
    });

    expectToolError(result, "invalid arguments");
    expect(existsSync(join(root, "issues"))).toBe(false);
  });

  it("rejects an issues directory that symlinks outside the workspace", () => {
    const symlinkRoot = mkdtempSync(join(tmpdir(), "devsecops-mcp-symlink-"));
    try {
      symlinkSync(outside, join(symlinkRoot, "issues"), "dir");
      const scoped = new ToolRegistry({ root: symlinkRoot, policy: new AllowlistPolicy(CONFIG) });

      const result = scoped.execute("report.create", {
        id: "issue-2",
        title: "Escape",
        body: "Must not be written.",
      });

      expectToolError(result, "escapes the workspace root");
      expect(existsSync(join(outside, "issue-2.md"))).toBe(false);
    } finally {
      rmSync(symlinkRoot, { recursive: true, force: true });
    }
  });

  it("does not overwrite an existing report", () => {
    const args = { id: "issue-3", title: "First", body: "Original body." };
    const first = registry.execute("report.create", args);
    expect(first.isError).toBeUndefined();

    const second = registry.execute("report.create", args);

    expectToolError(second, "already exists");
    expect(readFileSync(join(root, "issues", "issue-3.md"), "utf8")).toContain("Original body.");
  });

  it("requires a body", () => {
    const result = registry.execute("report.create", { id: "issue-4", title: "No body" });

    expectToolError(result, "required");
  });
});
