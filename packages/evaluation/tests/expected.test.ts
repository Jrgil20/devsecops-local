import { describe, expect, it } from "vitest";

import {
  documentOfRef,
  parseExpected,
  prPartition,
  totalDefects,
} from "../src/index.js";
import { expectedSet, ruleDocuments } from "./fixtures.js";

describe("parseExpected", () => {
  it("accepts the golden-set schema version 2", () => {
    const result = parseExpected(expectedSet);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.prs).toHaveLength(2);
      expect(totalDefects(result.value)).toBe(3);
    }
  });

  it("rejects the older schema version", () => {
    const result = parseExpected({ ...expectedSet, version: 1 });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("version");
    }
  });

  it("rejects a set without the hold-out partition", () => {
    const { holdout: _omitted, ...withoutHoldout } = expectedSet;
    const result = parseExpected(withoutHoldout);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("holdout");
    }
  });

  it("rejects an unknown severity", () => {
    const broken = structuredClone(expectedSet) as {
      prs: { defects: { severity: string }[] }[];
    };
    broken.prs[0]!.defects[0]!.severity = "critical";

    const result = parseExpected(broken);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("severity");
    }
  });
});

describe("prPartition", () => {
  it("returns holdout only for the declared PRs", () => {
    expect(prPartition(expectedSet, "PR-002")).toBe("holdout");
    expect(prPartition(expectedSet, "PR-001")).toBe("train");
  });
});

describe("documentOfRef", () => {
  it("drops section and chunk index from a chunk id", () => {
    expect(documentOfRef("adr/ADR-001.md#layered#0")).toBe("adr/ADR-001.md");
    expect(documentOfRef("adr/ADR-001.md")).toBe("adr/ADR-001.md");
  });

  it("resolves the corpus document for every expected rule", () => {
    for (const rule of ruleDocuments.keys()) {
      expect(ruleDocuments.get(rule)).toBeTruthy();
    }
  });
});
