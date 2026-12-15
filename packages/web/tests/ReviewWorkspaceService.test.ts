import { resolve as resolvePath } from "node:path";
import { describe, expect, it } from "vitest";

import {
  ok,
  type IRetrievalIndex,
  type RetrievalQuery,
  type RetrievedChunk,
} from "@devsecops/core";

import {
  CapturingRetrievalIndex,
  ReviewWorkspaceService,
  normalizeChatCompletionsUrl,
  normalizeRerankerUrl,
} from "../src/service/ReviewWorkspaceService.js";

const WORKSPACE_ROOT = resolvePath(process.cwd());

describe("ReviewWorkspaceService helpers", () => {
  it("normalizes reranker and router endpoint URLs cleanly", () => {
    expect(normalizeRerankerUrl("http://127.0.0.1:8083")).toBe(
      "http://127.0.0.1:8083/v1/rerank",
    );
    expect(normalizeRerankerUrl("http://127.0.0.1:8083/")).toBe(
      "http://127.0.0.1:8083/v1/rerank",
    );
    expect(normalizeRerankerUrl("http://127.0.0.1:8083/v1/rerank")).toBe(
      "http://127.0.0.1:8083/v1/rerank",
    );
    expect(normalizeRerankerUrl("http://127.0.0.1:8083/v1/rerank/")).toBe(
      "http://127.0.0.1:8083/v1/rerank",
    );

    expect(normalizeChatCompletionsUrl("http://127.0.0.1:8080")).toBe(
      "http://127.0.0.1:8080/v1/chat/completions",
    );
    expect(normalizeChatCompletionsUrl("http://127.0.0.1:8080///")).toBe(
      "http://127.0.0.1:8080/v1/chat/completions",
    );
    expect(
      normalizeChatCompletionsUrl("http://127.0.0.1:8080/v1/chat/completions"),
    ).toBe("http://127.0.0.1:8080/v1/chat/completions");
    expect(
      normalizeChatCompletionsUrl("http://127.0.0.1:8080/v1/chat/completions/"),
    ).toBe("http://127.0.0.1:8080/v1/chat/completions");
  });

  it("memoizes duplicate retrieval searches and captures retrieved chunks", async () => {
    const sampleChunks: readonly RetrievedChunk[] = [
      {
        id: "chunk-1",
        document: "adr/ADR-001.md",
        section: "Layering",
        text: "Domain must not import infrastructure.",
        score: 0.91,
      },
    ];
    let innerCalls = 0;
    const inner: IRetrievalIndex = {
      async search(_query: RetrievalQuery) {
        innerCalls += 1;
        return ok(sampleChunks);
      },
    };

    const wrapper = new CapturingRetrievalIndex(inner);
    const first = await wrapper.search({ text: "domain imports postgres", k: 5 });
    const second = await wrapper.search({ text: "domain imports postgres", k: 5 });

    expect(innerCalls).toBe(1);
    expect(wrapper.searchCalls).toBe(1);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(wrapper.lastQuery).toBe("domain imports postgres");
    expect(wrapper.lastChunks).toEqual(sampleChunks);
  });

  it("exposes normalized routerUrl and rerankerUrl in modelConfig only in live fused mode", () => {
    const liveFused = new ReviewWorkspaceService({
      workspaceRoot: WORKSPACE_ROOT,
      mock: false,
      retriever: "fused",
      routerUrl: "http://127.0.0.1:8090/",
      rerankerUrl: "http://127.0.0.1:8092/",
    });
    expect(liveFused.modelConfig).toMatchObject({
      mode: "live",
      retriever: "fused",
      routerUrl: "http://127.0.0.1:8090/v1/chat/completions",
      rerankerUrl: "http://127.0.0.1:8092/v1/rerank",
    });

    const mockFused = new ReviewWorkspaceService({
      workspaceRoot: WORKSPACE_ROOT,
      mock: true,
      retriever: "fused",
    });
    expect(mockFused.modelConfig["routerUrl"]).toBeUndefined();
    expect(mockFused.modelConfig["rerankerUrl"]).toBeUndefined();

    const liveHybrid = new ReviewWorkspaceService({
      workspaceRoot: WORKSPACE_ROOT,
      mock: false,
      retriever: "hybrid",
    });
    expect(liveHybrid.modelConfig["routerUrl"]).toBeUndefined();
    expect(liveHybrid.modelConfig["rerankerUrl"]).toBeUndefined();
  });
});
