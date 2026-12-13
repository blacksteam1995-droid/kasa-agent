// Checks that server.mjs serves the assistant's public files the way other agent sites
// need them: CORS on the agent files only, the sandbox worker's CSP, JavaScript types,
// the .well-known folder, and no framing block on the bridge. It starts the real server
// on a local port and requests only local paths (no /api call reaches the internet).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import test from "node:test";
import { fileURLToPath } from "node:url";

const PORT = 18093;
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = fileURLToPath(new URL("../", import.meta.url));

let server = null;

test.before(async () => {
  server = spawn(process.execPath, ["server.mjs"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", COINGECKO_API_KEY: "" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [chunk] = await once(server.stdout, "data");
  assert.match(String(chunk), /Kasa on/);
});

test.after(() => {
  server?.kill();
});

const get = (path) => fetch(`${BASE}${path}`, { headers: { Origin: "https://caller.example" } });

test("agent files are public with CORS and the right types", async () => {
  const files = {
    "/agent-manifest.json": "application/json",
    "/kasa_payment_desk.network.json": "application/json",
    "/links.json": "application/json",
    "/agent-mcp.json": "application/json",
    "/.well-known/nsdeploy.json": "application/json",
    "/.well-known/nsdeploy-agent.json": "application/json",
    "/bridge/action-bridge.html": "text/html",
    "/bridge/agent-manifest.json": "application/json",
    "/bridge/bridge-actions.js": "text/javascript",
    "/runtime/action-bridge.js": "text/javascript",
    "/runtime/langchain-runner.mjs": "text/javascript",
    "/site.js": "text/javascript",
    "/site-actions.js": "text/javascript",
  };
  for (const [path, type] of Object.entries(files)) {
    const r = await get(path);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get("access-control-allow-origin"), "*", path);
    assert.ok(r.headers.get("content-type").startsWith(type), `${path}: ${r.headers.get("content-type")}`);
    assert.equal(r.headers.get("x-frame-options"), null, path);
    await r.arrayBuffer();
  }
});

test("the sandbox worker gets its Content-Security-Policy", async () => {
  const r = await get("/runtime/sandbox-worker.js");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-security-policy"), "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'");
  await r.arrayBuffer();
});

test("the pages and the health check still work, without the CORS header", async () => {
  for (const path of ["/", "/pay.html", "/js/merchant.js", "/js/checkout-core.js", "/app.css"]) {
    const r = await get(path);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get("access-control-allow-origin"), null, path);
    await r.arrayBuffer();
  }
  const health = await get("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.headers.get("access-control-allow-origin"), null, "The /api proxies must not be opened to other sites.");
  const body = await health.json();
  assert.equal(body.coingeckoKey, false);
  const home = await (await get("/")).text();
  assert.ok(home.includes('id="assistant"'));
});

test("paths outside public/ are not served", async () => {
  for (const path of ["/../server.mjs", "/%2e%2e/server.mjs", "/.env"]) {
    const r = await get(path);
    assert.notEqual(r.status, 200, path);
    await r.arrayBuffer();
  }
});
