import { resolve as resolvePath } from "node:path";
import { describe, expect, it } from "vitest";

import { LocalCveStore } from "../src/cve/LocalCveStore.js";

const SNAPSHOT_PATH = resolvePath(process.cwd(), "security/cve-snapshot.json");

describe("LocalCveStore", () => {
  it("loads all 10 offline npm advisories from security/cve-snapshot.json", async () => {
    const store = await LocalCveStore.fromFile(SNAPSHOT_PATH);
    expect(store.size).toBe(10);

    const vulnerableCases: readonly [string, string][] = [
      ["lodash", "4.17.20"],
      ["semver", "7.3.8"],
      ["ws", "7.4.5"],
      ["tar", "6.1.10"],
      ["minimist", "1.2.5"],
      ["axios", "0.21.1"],
      ["jsonwebtoken", "8.5.1"],
      ["express", "4.17.1"],
      ["qs", "6.5.2"],
      ["follow-redirects", "1.15.4"],
    ];

    for (const [pkg, version] of vulnerableCases) {
      const hits = store.lookup({ package: pkg, version });
      expect(hits.length, `Expected advisory for ${pkg}@${version}`).toBeGreaterThan(0);
      expect(hits[0]?.package).toBe(pkg);
    }
  });

  it("handles semver range prefixes and does not flag patched versions", async () => {
    const store = await LocalCveStore.fromFile(SNAPSHOT_PATH);

    expect(store.lookup({ package: "lodash", version: "^4.17.20" }).length).toBe(1);
    expect(store.lookup({ package: "semver", version: "~7.3.8" }).length).toBe(1);

    expect(store.lookup({ package: "lodash", version: "4.17.21" })).toEqual([]);
    expect(store.lookup({ package: "semver", version: "7.5.2" })).toEqual([]);
    expect(store.lookup({ package: "jsonwebtoken", version: "9.0.0" })).toEqual([]);
    expect(store.lookup({ package: "nonexistent-pkg", version: "1.0.0" })).toEqual([]);
  });
});
