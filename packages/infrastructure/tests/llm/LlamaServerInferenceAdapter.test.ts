import { afterEach, describe, expect, it } from "vitest";

import { LlamaServerInferenceAdapter } from "../../src/llm/LlamaServerInferenceAdapter.js";
import {
  jsonResponse,
  startTestServer,
  type TestServer,
} from "./test-server.js";

const servers: TestServer[] = [];

async function createServer(
  handler: Parameters<typeof startTestServer>[0],
): Promise<TestServer> {
  const server = await startTestServer(handler);
  servers.push(server);
  return server;
}

afterEach(async () => {
  await Promise.all(servers.map(async (server) => server.close()));
  servers.length = 0;
});

describe("LlamaServerInferenceAdapter", () => {
  it("posts a chat completion and parses content, usage and latency", async () => {
    const server = await createServer((_request, response) => {
      jsonResponse(response, 200, {
        choices: [{ message: { role: "assistant", content: "refactor this" } }],
        usage: { prompt_tokens: 42, completion_tokens: 7 },
      });
    });
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: server.baseUrl,
      model: "qwen2.5-coder-1.5b-instruct",
    });

    const result = await adapter.complete({
      system: "you review code",
      user: "review this diff",
      maxTokens: 128,
      temperature: 0.3,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      throw new Error("expected a successful completion");
    }
    expect(result.value.text).toBe("refactor this");
    expect(result.value.tokensIn).toBe(42);
    expect(result.value.tokensOut).toBe(7);
    expect(result.value.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.value.latencyMs).toBeLessThan(5000);

    expect(server.requests).toHaveLength(1);
    const request = server.requests[0];
    if (request === undefined) {
      throw new Error("expected one recorded request");
    }
    expect(request.method).toBe("POST");
    expect(request.url).toBe("/v1/chat/completions");
    expect(request.headers["content-type"]).toContain("application/json");
    expect(JSON.parse(request.body)).toEqual({
      model: "qwen2.5-coder-1.5b-instruct",
      messages: [
        { role: "system", content: "you review code" },
        { role: "user", content: "review this diff" },
      ],
      max_tokens: 128,
      temperature: 0.3,
      stream: false,
    });
  });

  it("applies default sampling limits when the request omits them", async () => {
    const server = await createServer((_request, response) => {
      jsonResponse(response, 200, {
        choices: [{ message: { content: "ok" } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      });
    });
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: server.baseUrl,
      model: "m",
    });

    await adapter.complete({ system: "s", user: "u" });

    const request = server.requests[0];
    if (request === undefined) {
      throw new Error("expected one recorded request");
    }
    const body: unknown = JSON.parse(request.body);
    expect(body).toMatchObject({ max_tokens: 2048, temperature: 0.2 });
  });

  it("uses the injected fetch implementation instead of the network", async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      calls.push(input instanceof Request ? input.url : String(input));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "stub" } }],
          usage: { prompt_tokens: 2, completion_tokens: 3 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: "http://127.0.0.1:9",
      model: "m",
      fetchImpl,
    });

    const result = await adapter.complete({ system: "s", user: "u" });

    expect(result.ok).toBe(true);
    expect(calls).toEqual(["http://127.0.0.1:9/v1/chat/completions"]);
  });

  it("maps a non-2xx response to an http error with its status", async () => {
    const server = await createServer((_request, response) => {
      jsonResponse(response, 500, { error: "boom" });
    });
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: server.baseUrl,
      model: "m",
    });

    const result = await adapter.complete({ system: "s", user: "u" });

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("expected a failure");
    }
    expect(result.error.kind).toBe("http");
    expect(result.error.status).toBe(500);
    expect(result.error.message).toContain("500");
  });

  it("maps empty or whitespace-only content to an empty error", async () => {
    let calls = 0;
    const server = await createServer((_request, response) => {
      calls += 1;
      jsonResponse(response, 200, {
        choices: [{ message: { content: calls === 1 ? "" : "   \n\t" } }],
        usage: { prompt_tokens: 1, completion_tokens: 0 },
      });
    });
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: server.baseUrl,
      model: "m",
    });

    const first = await adapter.complete({ system: "s", user: "u" });
    const second = await adapter.complete({ system: "s", user: "u" });

    for (const result of [first, second]) {
      expect(result.ok).toBe(false);
      if (result.ok) {
        throw new Error("expected a failure");
      }
      expect(result.error.kind).toBe("empty");
    }
  });

  it("aborts and reports a timeout when the server is too slow", async () => {
    const server = await createServer((_request, response) => {
      const timer = setTimeout(() => {
        jsonResponse(response, 200, {
          choices: [{ message: { content: "late" } }],
        });
      }, 400);
      timer.unref();
    });
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: server.baseUrl,
      model: "m",
      timeoutMs: 50,
    });

    const startedAt = Date.now();
    const result = await adapter.complete({ system: "s", user: "u" });
    const elapsedMs = Date.now() - startedAt;

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("expected a failure");
    }
    expect(result.error.kind).toBe("timeout");
    expect(result.error.message).toContain("50");
    expect(elapsedMs).toBeLessThan(350);
  });

  it("maps malformed JSON to a parse error", async () => {
    const server = await createServer((_request, response) => {
      if (response.destroyed || response.writableEnded) {
        return;
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end("{ this is not json");
    });
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: server.baseUrl,
      model: "m",
    });

    const result = await adapter.complete({ system: "s", user: "u" });

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("expected a failure");
    }
    expect(result.error.kind).toBe("parse");
    expect(result.error.message).toMatch(/JSON/i);
  });

  it("maps a well-formed JSON body with no choices to a parse error", async () => {
    const server = await createServer((_request, response) => {
      jsonResponse(response, 200, { choices: [] });
    });
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: server.baseUrl,
      model: "m",
    });

    const result = await adapter.complete({ system: "s", user: "u" });

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("expected a failure");
    }
    expect(result.error.kind).toBe("parse");
  });

  it("maps a transport failure to an http error without a status", async () => {
    const fetchImpl: typeof fetch = async () => {
      throw new TypeError("fetch failed");
    };
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: "http://127.0.0.1:9",
      model: "m",
      fetchImpl,
    });

    const result = await adapter.complete({ system: "s", user: "u" });

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("expected a failure");
    }
    expect(result.error.kind).toBe("http");
    expect(result.error.status).toBeUndefined();
  });

  it("streams SSE deltas through onToken and records ttftMs", async () => {
    const server = await createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write(
        `data: ${JSON.stringify({ choices: [{ delta: { content: "hel" } }] })}\n\n`,
      );
      response.write(
        `data: ${JSON.stringify({ choices: [{ delta: { content: "lo" } }] })}\n\n`,
      );
      response.write(
        `data: ${JSON.stringify({
          choices: [],
          usage: { prompt_tokens: 5, completion_tokens: 2 },
        })}\n\n`,
      );
      response.end("data: [DONE]\n\n");
    });
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: server.baseUrl,
      model: "m",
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
    expect(tokens).toEqual(["hel", "lo"]);
    expect(result.value.text).toBe("hello");
    expect(result.value.tokensIn).toBe(5);
    expect(result.value.tokensOut).toBe(2);
    expect(result.value.ttftMs).toBeGreaterThanOrEqual(0);
    expect(result.value.ttftMs).toBeLessThan(5000);

    const request = server.requests[0];
    if (request === undefined) {
      throw new Error("expected one recorded request");
    }
    const body: unknown = JSON.parse(request.body);
    expect(body).toMatchObject({
      stream: true,
      stream_options: { include_usage: true },
    });
  });

  it("aborts a stalled SSE stream and reports a timeout", async () => {
    const server = await createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write(
        `data: ${JSON.stringify({ choices: [{ delta: { content: "par" } }] })}\n\n`,
      );
      // Intentionally never send [DONE] or close the stream.
    });
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: server.baseUrl,
      model: "m",
      timeoutMs: 50,
    });

    const startedAt = Date.now();
    const result = await adapter.complete({
      system: "s",
      user: "u",
      onToken: () => undefined,
    });
    const elapsedMs = Date.now() - startedAt;

    expect(result.ok).toBe(false);
    if (result.ok) {
      throw new Error("expected a failure");
    }
    expect(result.error.kind).toBe("timeout");
    expect(result.error.message).toContain("50");
    expect(elapsedMs).toBeLessThan(400);
  });

  it("forwards a JSON Schema as a strict response format", async () => {
    const server = await createServer((_request, response) => {
      jsonResponse(response, 200, {
        choices: [{ message: { content: '{"findings":[]}' } }],
        usage: { prompt_tokens: 3, completion_tokens: 2 },
      });
    });
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: server.baseUrl,
      model: "m",
    });
    const jsonSchema = {
      type: "object",
      properties: { findings: { type: "array" } },
      required: ["findings"],
    };

    const result = await adapter.complete({
      system: "s",
      user: "u",
      jsonSchema,
    });

    expect(result.ok).toBe(true);
    const request = server.requests[0];
    if (request === undefined) {
      throw new Error("expected one recorded request");
    }
    const body: unknown = JSON.parse(request.body);
    expect(body).toMatchObject({
      stream: false,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "review_output",
          strict: true,
          schema: jsonSchema,
        },
      },
    });
  });

  it("falls back to safe sampling defaults for invalid values", async () => {
    const server = await createServer((_request, response) => {
      jsonResponse(response, 200, {
        choices: [{ message: { content: "ok" } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      });
    });
    const adapter = new LlamaServerInferenceAdapter({
      baseUrl: server.baseUrl,
      model: "m",
    });

    const result = await adapter.complete({
      system: "s",
      user: "u",
      maxTokens: -1,
      temperature: Number.NaN,
    });

    expect(result.ok).toBe(true);
    const request = server.requests[0];
    if (request === undefined) {
      throw new Error("expected one recorded request");
    }
    const body: unknown = JSON.parse(request.body);
    expect(body).toMatchObject({ max_tokens: 2048, temperature: 0.2 });
  });
});
