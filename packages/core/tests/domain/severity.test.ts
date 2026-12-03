import { describe, expect, it } from "vitest";

import { compareSeverity, isSeverity, severityRank } from "../../src/domain/severity.js";

describe("severity", () => {
  it("accepts the four levels", () => {
    for (const level of ["blocker", "major", "minor", "nit"] as const) {
      expect(isSeverity(level)).toBe(true);
    }
  });

  it("rejects an unknown level", () => {
    expect(isSeverity("critical")).toBe(false);
    expect(isSeverity("")).toBe(false);
  });

  it("orders blocker before major before minor before nit", () => {
    expect(severityRank("blocker")).toBeLessThan(severityRank("major"));
    expect(severityRank("major")).toBeLessThan(severityRank("minor"));
    expect(severityRank("minor")).toBeLessThan(severityRank("nit"));
  });

  it("is antisymmetric", () => {
    expect(compareSeverity("blocker", "nit")).toBeLessThan(0);
    expect(compareSeverity("nit", "blocker")).toBeGreaterThan(0);
    expect(compareSeverity("major", "major")).toBe(0);
  });
});
