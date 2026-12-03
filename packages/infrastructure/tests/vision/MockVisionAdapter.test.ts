import { describe, expect, it } from "vitest";

import { MockVisionAdapter } from "../../src/vision/MockVisionAdapter.js";

const request = {
  system: "Describe the diagram.",
  user: "What do you see?",
  imageBase64: "aGVsbG8taW1hZ2U=",
  mimeType: "image/png",
} as const;

describe("MockVisionAdapter", () => {
  it("returns the same deterministic observation on every call", async () => {
    const adapter = new MockVisionAdapter();

    const first = await adapter.analyze(request);
    const second = await adapter.analyze(request);

    expect(first.ok).toBe(true);
    if (!first.ok || !second.ok) {
      return;
    }
    expect(first.value).toEqual(second.value);
    expect(first.value.components.length).toBeGreaterThan(0);
    expect(first.value.relations.length).toBeGreaterThan(0);
  });

  it("honours configured values and can fail deterministically", async () => {
    const success = new MockVisionAdapter({
      text: "fixed response",
      components: ["api", "db"],
      relations: ["api -> db"],
      tokensOut: 7,
      latencyMs: 3,
    });
    const failure = new MockVisionAdapter({
      error: { kind: "timeout", message: "mock timeout" },
    });

    const okResult = await success.analyze(request);
    const errorResult = await failure.analyze(request);

    expect(okResult).toEqual({
      ok: true,
      value: {
        text: "fixed response",
        components: ["api", "db"],
        relations: ["api -> db"],
        tokensOut: 7,
        latencyMs: 3,
      },
    });
    expect(errorResult).toEqual({
      ok: false,
      error: { kind: "timeout", message: "mock timeout" },
    });
  });
});
