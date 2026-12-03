import { afterEach, describe, expect, it, vi } from "vitest";

import { MockInferenceAdapter } from "../../src/llm/MockInferenceAdapter.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("MockInferenceAdapter", () => {
  it("returns identical completions for identical requests", async () => {
    const adapter = new MockInferenceAdapter();
    const request = { system: "you review code", user: "review this diff" };

    const first = await adapter.complete(request);
    const second = await adapter.complete(request);

    expect(first).toEqual(second);
    expect(first.ok).toBe(true);
    if (!first.ok) {
      throw new Error("expected a successful completion");
    }
    expect(first.value.text.length).toBeGreaterThan(0);
    expect(first.value.tokensIn).toBeGreaterThan(0);
  });

  it("estimates tokens deterministically from the request text", async () => {
    const adapter = new MockInferenceAdapter({ text: "abcdefgh" });

    const result = await adapter.complete({ system: "abc", user: "defgh" });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("expected a successful completion");
    }
    expect(result.value.tokensIn).toBe(2);
    expect(result.value.tokensOut).toBe(2);
    expect(result.value.latencyMs).toBe(0);
  });

  it("honours the configured completion text and latency", async () => {
    const adapter = new MockInferenceAdapter({
      text: "blocker: unsafe command execution",
      latencyMs: 12,
    });

    const result = await adapter.complete({ system: "s", user: "u" });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("expected a successful completion");
    }
    expect(result.value.text).toBe("blocker: unsafe command execution");
    expect(result.value.latencyMs).toBe(12);
  });

  it("streams the completion through onToken and reports ttftMs", async () => {
    const adapter = new MockInferenceAdapter({
      text: "structured review output",
      ttftMs: 7,
    });
    const tokens: string[] = [];

    const result = await adapter.complete({
      system: "s",
      user: "u",
      onToken: (token) => tokens.push(token),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("expected a successful completion");
    }
    expect(tokens.length).toBeGreaterThan(1);
    expect(tokens.join("")).toBe("structured review output");
    expect(result.value.ttftMs).toBe(7);
  });

  it("never touches the network", async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error("the mock must not perform network calls");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const adapter = new MockInferenceAdapter();

    const result = await adapter.complete({ system: "s", user: "u" });

    expect(result.ok).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
