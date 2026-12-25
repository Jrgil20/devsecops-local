import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  fetchGithubPrDiff,
  isValidGitRef,
  listWorkspaceDirectories,
  parseGithubPrUrl,
  parseGithubRepoUrl,
  startWebServer,
} from "../src/index.js";
import { ReviewWorkspaceService } from "../src/service/ReviewWorkspaceService.js";

describe("GithubSourceHelper strict URL and SSRF validation", () => {
  it("parses valid GitHub PR URLs and rejects unsafe inputs", () => {
    const valid = parseGithubPrUrl(
      "https://github.com/NRC25783-G4-ArrowMaze/arrowmaze-backend/pull/22",
    );
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.value.owner).toBe("NRC25783-G4-ArrowMaze");
      expect(valid.value.repo).toBe("arrowmaze-backend");
      expect(valid.value.pullNumber).toBe(22);
      expect(valid.value.diffUrl).toBe(
        "https://github.com/NRC25783-G4-ArrowMaze/arrowmaze-backend/pull/22.diff",
      );
    }

    expect(parseGithubPrUrl("http://github.com/a/b/pull/1").ok).toBe(false);
    expect(parseGithubPrUrl("https://evil.example/a/b/pull/1").ok).toBe(false);
    expect(parseGithubPrUrl("https://user:pass@github.com/a/b/pull/1").ok).toBe(false);
    expect(parseGithubPrUrl("https://github.com:8443/a/b/pull/1").ok).toBe(false);
    expect(parseGithubPrUrl("https://github.com/a/b/issues/1").ok).toBe(false);
    expect(parseGithubPrUrl("https://github.com/a/b/pull/0").ok).toBe(false);
    expect(parseGithubPrUrl("https://github.com/a/../pull/1").ok).toBe(false);
  });

  it("parses valid GitHub repository URLs and owner/repo shorthand", () => {
    const full = parseGithubRepoUrl("https://github.com/Jrgil20/devsecops-local.git");
    expect(full.ok).toBe(true);
    if (full.ok) {
      expect(full.value.canonicalUrl).toBe("https://github.com/Jrgil20/devsecops-local.git");
      expect(full.value.cloneDirName).toBe("jrgil20--devsecops-local");
    }

    const short = parseGithubRepoUrl("Jrgil20/IA_Aplicada");
    expect(short.ok).toBe(true);
    if (short.ok) {
      expect(short.value.cloneDirName).toBe("jrgil20--ia_aplicada");
    }

    expect(parseGithubRepoUrl("https://gitlab.com/a/b").ok).toBe(false);
    expect(parseGithubRepoUrl("file:///etc/passwd").ok).toBe(false);
    expect(parseGithubRepoUrl("../escape/repo").ok).toBe(false);
  });

  it("allows safe redirect to patch-diff.githubusercontent.com and blocks external redirects", async () => {
    const sampleDiff = "diff --git a/a.ts b/a.ts\n+export const ok = true;\n";
    const allowedFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.startsWith("https://github.com/")) {
        return new Response(null, {
          status: 302,
          headers: {
            location: "https://patch-diff.githubusercontent.com/raw/a/b/pull/1.diff",
          },
        });
      }
      return new Response(sampleDiff, { status: 200 });
    };

    const okRes = await fetchGithubPrDiff("https://github.com/a/b/pull/1", {
      fetchFn: allowedFetch,
    });
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.value.diff).toContain("export const ok = true;");
    }

    const blockedFetch: typeof fetch = async () =>
      new Response(null, {
        status: 302,
        headers: { location: "https://attacker.example/leak" },
      });

    const deniedRes = await fetchGithubPrDiff("https://github.com/a/b/pull/1", {
      fetchFn: blockedFetch,
    });
    expect(deniedRes.ok).toBe(false);
    if (!deniedRes.ok) {
      expect(deniedRes.error.code).toBe("host_not_allowed");
    }

    const oversizedFetch: typeof fetch = async () =>
      new Response("x".repeat(200), {
        status: 200,
        headers: { "content-length": "200" },
      });
    const capRes = await fetchGithubPrDiff("https://github.com/a/b/pull/1", {
      fetchFn: oversizedFetch,
      maxBytes: 64,
    });
    expect(capRes.ok).toBe(false);
    if (!capRes.ok) {
      expect(capRes.error.code).toBe("too_large");
    }
  });
});

describe("LocalRepoService & opt-in GitHub server gates", () => {
  it("validates git refs safely against flag injection and traversal", () => {
    expect(isValidGitRef("main")).toBe(true);
    expect(isValidGitRef("feature/ui-refresh")).toBe(true);
    expect(isValidGitRef("HEAD~1")).toBe(true);
    expect(isValidGitRef("--exec=id")).toBe(false);
    expect(isValidGitRef("-p")).toBe(false);
    expect(isValidGitRef("main..other")).toBe(false);
  });

  it("lists workspace directories & patch files while blocking path escapes", async () => {
    const root = await mkdtemp(join(tmpdir(), "devsecops-src-"));
    try {
      await mkdir(join(root, "repos", "demo"), { recursive: true });
      await mkdir(join(root, "node_modules", "pkg"), { recursive: true });
      await writeFile(join(root, "sample.diff"), "diff --git a/x b/x\n", "utf8");
      await writeFile(join(root, "arch.mmd"), "flowchart LR\n  A-->B\n", "utf8");

      const listing = await listWorkspaceDirectories(root, ".");
      expect(listing.ok).toBe(true);
      if (listing.ok) {
        expect(listing.value.directories.map((d) => d.name)).toEqual(["repos"]);
        expect(listing.value.patchFiles).toEqual(["arch.mmd", "sample.diff"]);
      }

      const escape = await listWorkspaceDirectories(root, "../../etc");
      expect(escape.ok).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("blocks GitHub PR import and repo clone by default when allowGithub is false and audits denials", async () => {
    const root = await mkdtemp(join(tmpdir(), "devsecops-gh-off-"));
    const repoRoot = process.cwd();
    const service = new ReviewWorkspaceService({
      workspaceRoot: root,
      corpusDir: join(repoRoot, "corpus"),
      securityDir: join(repoRoot, "security"),
      fixturesDir: join(repoRoot, "fixtures"),
      auditFilePath: join(root, "audit.jsonl"),
      mock: true,
    });
    const running = await startWebServer({ service, host: "127.0.0.1", port: 0 });
    try {
      const health = (await (await fetch(`${running.url}/api/health`)).json()) as {
        network: string;
        allowGithub: boolean;
      };
      expect(health.network).toBe("disabled");
      expect(health.allowGithub).toBe(false);

      const prRes = await fetch(`${running.url}/api/github/pr-diff`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url: "https://github.com/Jrgil20/devsecops-local/pull/1",
        }),
      });
      expect(prRes.status).toBe(403);
      const prBody = (await prRes.json()) as { error: string };
      expect(prBody.error).toBe("github_disabled");

      const cloneRes = await fetch(`${running.url}/api/github/clone`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: "https://github.com/Jrgil20/devsecops-local" }),
      });
      expect(cloneRes.status).toBe(403);
      const cloneBody = (await cloneRes.json()) as { error: string };
      expect(cloneBody.error).toBe("github_disabled");

      const audit = (await (await fetch(`${running.url}/api/audit`)).json()) as {
        chainValid: boolean;
        entries: { tool: string; decision: string; result: string }[];
      };
      expect(audit.chainValid).toBe(true);
      expect(
        audit.entries.some(
          (e) => e.tool === "github.pr_diff" && e.decision === "deny" && e.result === "blocked",
        ),
      ).toBe(true);
      expect(
        audit.entries.some(
          (e) => e.tool === "github.clone" && e.decision === "deny" && e.result === "blocked",
        ),
      ).toBe(true);
    } finally {
      await running.close();
      await rm(root, { recursive: true, force: true });
    }
  });
});
