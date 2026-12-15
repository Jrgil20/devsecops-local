#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { performance } from "node:perf_hooks";

const MOCK_ENDPOINTS = [
  { name: "web", port: 8091, url: "http://127.0.0.1:8091/api/health" },
];

const SPARK_ENDPOINTS = [
  { name: "llm", port: 8087, url: "http://127.0.0.1:8087/health" },
  { name: "vlm", port: 8088, url: "http://127.0.0.1:8088/health" },
  { name: "embeddings", port: 8089, url: "http://127.0.0.1:8089/health" },
  { name: "web", port: 8091, url: "http://127.0.0.1:8091/api/health" },
  { name: "reranker", port: 8092, url: "http://127.0.0.1:8092/health" },
  { name: "router", port: 8093, url: "http://127.0.0.1:8093/health" },
];

function parseArgs(argv) {
  let mode = "mock";
  let timeoutMs = 180_000;
  let intervalMs = 1_000;
  let json = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--mock") {
      mode = "mock";
    } else if (arg === "--spark") {
      mode = "spark";
    } else if (arg === "--mode") {
      i += 1;
      const value = argv[i];
      if (value !== "mock" && value !== "spark") {
        throw new Error(`Invalid --mode value "${value ?? ""}": expected "mock" or "spark"`);
      }
      mode = value;
    } else if (arg === "--timeout-ms") {
      i += 1;
      const parsed = Number.parseInt(argv[i] ?? "", 10);
      if (!Number.isInteger(parsed) || parsed < 100) {
        throw new Error(`Invalid --timeout-ms value "${argv[i] ?? ""}"`);
      }
      timeoutMs = parsed;
    } else if (arg === "--interval-ms") {
      i += 1;
      const parsed = Number.parseInt(argv[i] ?? "", 10);
      if (!Number.isInteger(parsed) || parsed < 50) {
        throw new Error(`Invalid --interval-ms value "${argv[i] ?? ""}"`);
      }
      intervalMs = parsed;
    } else if (arg === "--json") {
      json = true;
    } else {
      throw new Error(`Unknown flag: ${arg}`);
    }
  }

  return { mode, timeoutMs, intervalMs, json };
}

async function checkEndpoint(endpoint, requestTimeoutMs = 3_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
  const started = performance.now();
  try {
    const res = await fetch(endpoint.url, { signal: controller.signal });
    const latencyMs = Math.round(performance.now() - started);
    return {
      name: endpoint.name,
      port: endpoint.port,
      url: endpoint.url,
      ok: res.status === 200,
      status: res.status,
      latencyMs,
      error: res.status === 200 ? null : `HTTP ${res.status}`,
    };
  } catch (error) {
    const latencyMs = Math.round(performance.now() - started);
    return {
      name: endpoint.name,
      port: endpoint.port,
      url: endpoint.url,
      ok: false,
      status: null,
      latencyMs,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

function parseLocalAddressPort(token) {
  const trimmed = token.trim();
  const bracketMatch = /^\[([^\]]+)\]:(\d+)$/.exec(trimmed);
  if (bracketMatch !== null) {
    return {
      host: `[${bracketMatch[1]}]`,
      port: Number.parseInt(bracketMatch[2], 10),
    };
  }
  const lastColon = trimmed.lastIndexOf(":");
  if (lastColon === -1) {
    return null;
  }
  const host = trimmed.slice(0, lastColon);
  const port = Number.parseInt(trimmed.slice(lastColon + 1), 10);
  if (!Number.isInteger(port)) {
    return null;
  }
  return { host, port };
}

function isWildcardBind(host) {
  return host === "0.0.0.0" || host === "*" || host === "[::]" || host === "::" || host === "[::0]";
}

function isLoopbackBind(host) {
  return host === "127.0.0.1" || host === "[::1]" || host === "::1";
}

function verifyLoopbackBindings(activePorts) {
  let stdout = "";
  try {
    stdout = execFileSync("ss", ["-ltn"], { encoding: "utf8" });
  } catch (error) {
    return {
      ok: false,
      error: `Failed to execute ss -ltn: ${error instanceof Error ? error.message : String(error)}`,
      bindings: [],
      violations: [],
    };
  }

  const portSet = new Set(activePorts);
  const bindings = [];
  const violations = [];
  const listeningPorts = new Set();

  for (const line of stdout.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("State")) {
      continue;
    }
    const cols = trimmed.split(/\s+/);
    // Expected columns: State Recv-Q Send-Q Local-Address:Port Peer-Address:Port
    const localCol = cols[3];
    if (localCol === undefined) {
      continue;
    }
    const parsed = parseLocalAddressPort(localCol);
    if (parsed === null || !portSet.has(parsed.port)) {
      continue;
    }
    listeningPorts.add(parsed.port);
    const wildcard = isWildcardBind(parsed.host);
    const loopback = isLoopbackBind(parsed.host);
    const entry = {
      port: parsed.port,
      address: localCol,
      host: parsed.host,
      loopback,
      wildcard,
    };
    bindings.push(entry);
    if (wildcard || !loopback) {
      violations.push(entry);
    }
  }

  const missingPorts = activePorts.filter((p) => !listeningPorts.has(p));

  return {
    ok: violations.length === 0 && missingPorts.length === 0,
    error:
      violations.length > 0
        ? `RNF-013 violation: non-loopback listener detected on ${violations.map((v) => v.address).join(", ")}`
        : missingPorts.length > 0
          ? `Ports not listening on loopback: ${missingPorts.join(", ")}`
          : null,
    bindings,
    violations,
    missingPorts,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const endpoints = options.mode === "spark" ? SPARK_ENDPOINTS : MOCK_ENDPOINTS;
  const activePorts = endpoints.map((e) => e.port);
  const startedAt = performance.now();
  const deadline = startedAt + options.timeoutMs;

  let endpointResults = [];
  let allHttpHealthy = false;

  while (true) {
    endpointResults = await Promise.all(endpoints.map((ep) => checkEndpoint(ep)));
    allHttpHealthy = endpointResults.every((r) => r.ok);
    if (allHttpHealthy || performance.now() >= deadline) {
      break;
    }
    const remaining = Math.max(0, deadline - performance.now());
    await sleep(Math.min(options.intervalMs, remaining));
  }

  const loopbackCheck = verifyLoopbackBindings(activePorts);
  const elapsedMs = Math.round(performance.now() - startedAt);
  const ok = allHttpHealthy && loopbackCheck.ok;

  const summary = {
    ok,
    mode: options.mode,
    elapsedMs,
    endpoints: endpointResults,
    loopbackOnly: loopbackCheck,
  };

  if (options.json) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  } else {
    process.stdout.write(
      `[health] modo=${options.mode} estado=${ok ? "OK" : "FALLO"} tiempo=${(elapsedMs / 1000).toFixed(2)}s\n`,
    );
    for (const ep of endpointResults) {
      const state = ep.ok ? "OK" : `ERROR (${ep.error ?? "desconocido"})`;
      process.stdout.write(`  - ${ep.name} (127.0.0.1:${ep.port}): ${state} [${ep.latencyMs}ms]\n`);
    }
    if (loopbackCheck.ok) {
      process.stdout.write(
        `  - RNF-013 (solo loopback 127.0.0.1): OK (${loopbackCheck.bindings.length} puerto(s) verificados)\n`,
      );
    } else {
      process.stdout.write(`  - RNF-013 (solo loopback 127.0.0.1): FALLO — ${loopbackCheck.error}\n`);
    }
  }

  process.exit(ok ? 0 : 1);
}

main().catch((error) => {
  process.stderr.write(
    `Error en scripts/health.mjs: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
});
