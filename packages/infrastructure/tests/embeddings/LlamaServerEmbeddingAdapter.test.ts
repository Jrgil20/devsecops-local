import { describe, expect, it } from "vitest";

import { LlamaServerEmbeddingAdapter } from "../../src/embeddings/LlamaServerEmbeddingAdapter.js";
import { MockEmbeddingAdapter } from "../../src/embeddings/MockEmbeddingAdapter.js";
import { startTestServer } from "../llm/test-server.js";

const JSON_HEADERS = { "content-type": "application/json" };

describe("LlamaServerEmbeddingAdapter", () => {
  it("posts model and input and returns the vectors", async () => {
    const server = await startTestServer((_request, response) => {
      response.writeHead(200, JSON_HEADERS);
      response.end(
        JSON.stringify({
          data: [{ embedding: [1, 2, 3] }, { embedding: [4, 5, 6] }],
        }),
      );
    });

    try {
      const adapter = new LlamaServerEmbeddingAdapter({
        baseUrl: server.baseUrl,
        model: "bge-m3",
      });
      const result = await adapter.embed({ texts: ["uno", "dos"] });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([
          [1, 2, 3],
          [4, 5, 6],
        ]);
      }
      const body = JSON.parse(server.requests[0]?.body ?? "{}") as {
        model?: string;
        input?: string[];
      };
      expect(body.model).toBe("bge-m3");
      expect(body.input).toEqual(["uno", "dos"]);
    } finally {
      await server.close();
    }
  });

  it("maps a non-2xx response to http", async () => {
    const server = await startTestServer((_request, response) => {
      response.writeHead(503, JSON_HEADERS);
      response.end("{}");
    });

    try {
      const adapter = new LlamaServerEmbeddingAdapter({
        baseUrl: server.baseUrl,
        model: "bge-m3",
      });
      const result = await adapter.embed({ texts: ["uno"] });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.kind).toBe("http");
        expect(result.error.status).toBe(503);
      }
    } finally {
      await server.close();
    }
  });

  it("maps an aborted request to timeout", async () => {
    const server = await startTestServer((_request, response) => {
      setTimeout(() => {
        response.writeHead(200, JSON_HEADERS);
        response.end(JSON.stringify({ data: [{ embedding: [1] }] }));
      }, 400);
    });

    try {
      const adapter = new LlamaServerEmbeddingAdapter({
        baseUrl: server.baseUrl,
        model: "bge-m3",
        timeoutMs: 50,
      });
      const result = await adapter.embed({ texts: ["uno"] });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.kind).toBe("timeout");
      }
    } finally {
      await server.close();
    }
  });

  it("rejects a vector count that does not match the input", async () => {
    const server = await startTestServer((_request, response) => {
      response.writeHead(200, JSON_HEADERS);
      response.end(JSON.stringify({ data: [{ embedding: [1, 2, 3] }] }));
    });

    try {
      const adapter = new LlamaServerEmbeddingAdapter({
        baseUrl: server.baseUrl,
        model: "bge-m3",
      });
      const result = await adapter.embed({ texts: ["uno", "dos"] });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.kind).toBe("empty");
      }
    } finally {
      await server.close();
    }
  });

  it("rejects malformed JSON as empty", async () => {
    const server = await startTestServer((_request, response) => {
      response.writeHead(200, JSON_HEADERS);
      response.end("not-json");
    });

    try {
      const adapter = new LlamaServerEmbeddingAdapter({
        baseUrl: server.baseUrl,
        model: "bge-m3",
      });
      const result = await adapter.embed({ texts: ["uno"] });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.kind).toBe("empty");
      }
    } finally {
      await server.close();
    }
  });

  it("returns an empty vector list without calling the server", async () => {
    const server = await startTestServer((_request, response) => {
      response.writeHead(500);
      response.end();
    });

    try {
      const adapter = new LlamaServerEmbeddingAdapter({
        baseUrl: server.baseUrl,
        model: "bge-m3",
      });
      const result = await adapter.embed({ texts: [] });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual([]);
      }
      expect(server.requests).toHaveLength(0);
    } finally {
      await server.close();
    }
  });
});

describe("MockEmbeddingAdapter", () => {
  it("is deterministic and returns one vector per text", async () => {
    const adapter = new MockEmbeddingAdapter({ dimensions: 8 });
    const first = await adapter.embed({ texts: ["uno", "dos"] });
    const second = await adapter.embed({ texts: ["uno", "dos"] });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(first.value).toHaveLength(2);
      expect(first.value[0]).toHaveLength(8);
      expect(first.value).toEqual(second.value);
    }
  });
});
