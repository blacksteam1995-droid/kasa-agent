// Kasa: local server. No dependencies, Node 18+.
//   node server.mjs   ->  http://localhost:8787
// Serves ./public and three small proxies so no key ever reaches the browser:
//   /api/cg/*   -> Coingecko API (your COINGECKO_API_KEY is added here)
//   /api/jup/*  -> Jupiter swap API (quote, swap)
//   /api/rpc    -> Solana JSON-RPC (SOLANA_RPC_URL or the public endpoint)
// The agent files in ./public (agent-manifest.json, the network, .well-known/, bridge/,
// runtime/) are served with Access-Control-Allow-Origin: * so other agent sites can call
// the Kasa payment desk network.
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUB = path.join(ROOT, "public");
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || (process.env.RENDER ? "0.0.0.0" : "127.0.0.1"); // localhost only unless hosted

const envFile = path.join(ROOT, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const KEY = process.env.COINGECKO_API_KEY || "";
// Without a key, requests go through the public Long Tail Builder Kit proxy (fine for trying the app).
const KIT_PROXY = (process.env.KIT_PROXY_BASE || "https://faint-thicket-5vqq.here.now").replace(/\/$/, "");
const RPC = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const JUP = "https://lite-api.jup.ag/swap/v1";

// Only these Coingecko paths are forwarded.
const CG_ALLOW = [
  /^\/simple\/price$/,
  /^\/simple\/supported_vs_currencies$/,
  /^\/onchain\/networks\/solana\/tokens\/multi\/[A-Za-z0-9,]+$/,
  /^\/onchain\/networks\/solana\/tokens\/[A-Za-z0-9]+\/info$/,
  /^\/onchain\/simple\/networks\/solana\/token_price\/[A-Za-z0-9,]+$/,
];
const RPC_ALLOW = new Set(["getBalance", "getTokenAccountsByOwner", "getAccountInfo", "getSignaturesForAddress",
  "getTransaction", "getSignatureStatuses", "getLatestBlockhash"]);

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".hocon": "text/plain; charset=utf-8",
  ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

// Open agentic web: the assistant's public files, which other agent sites and tools read
// from their own origin (agentify-website, "Static hosting"). Only these static files get
// Access-Control-Allow-Origin: *, never the /api proxies. Nothing blocks framing, so other
// sites can load bridge/action-bridge.html in a hidden frame.
const AGENT_PUBLIC = [
  /^\/agent-manifest\.json$/, /^\/links\.json$/, /^\/agent-mcp\.json$/,
  /^\/[A-Za-z0-9_-]+\.network\.json$/, /^\/[A-Za-z0-9_-]+\.hocon$/,
  /^\/\.well-known\//, /^\/bridge\//, /^\/runtime\//, /^\/site\.js$/, /^\/site-actions\.js$/,
];
const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
function agentHeaders(pathname) {
  const h = {};
  if (AGENT_PUBLIC.some((re) => re.test(pathname))) h["access-control-allow-origin"] = "*";
  if (pathname === "/runtime/sandbox-worker.js") h["content-security-policy"] = WORKER_CSP;
  return h;
}

const send = (res, code, body, type = "application/json", extra = {}) => {
  res.writeHead(code, { "content-type": type, "cache-control": "no-store", ...extra });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};

async function pipe(res, r) {
  res.writeHead(r.status, { "content-type": r.headers.get("content-type") || "application/json", "cache-control": "no-store" });
  res.end(Buffer.from(await r.arrayBuffer()));
}

async function readBody(req, limit = 200_000) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw new Error("body too large"); chunks.push(c); }
  return Buffer.concat(chunks).toString("utf8");
}

async function cg(res, url) {
  const p = url.pathname.slice("/api/cg".length);
  if (!CG_ALLOW.some((re) => re.test(p))) return send(res, 404, { error: "route not allowed" });
  const target = KEY ? `https://pro-api.coingecko.com/api/v3${p}${url.search}` : `${KIT_PROXY}/api/cg${p}${url.search}`;
  const r = await fetch(target, { headers: { accept: "application/json", ...(KEY ? { "x-cg-pro-api-key": KEY } : {}) } });
  return pipe(res, r);
}

async function jup(req, res, url) {
  const p = url.pathname.slice("/api/jup".length);
  if (p === "/quote" && req.method === "GET") return pipe(res, await fetch(`${JUP}/quote${url.search}`));
  if (p === "/swap" && req.method === "POST") {
    const body = await readBody(req);
    return pipe(res, await fetch(`${JUP}/swap`, { method: "POST", headers: { "content-type": "application/json" }, body }));
  }
  return send(res, 404, { error: "route not allowed" });
}

async function rpc(req, res) {
  if (req.method !== "POST") return send(res, 405, { error: "POST only" });
  const body = await readBody(req);
  let msg; try { msg = JSON.parse(body); } catch { return send(res, 400, { error: "bad json" }); }
  const calls = Array.isArray(msg) ? msg : [msg];
  if (!calls.every((c) => RPC_ALLOW.has(c.method))) return send(res, 403, { error: "method not allowed" });
  return pipe(res, await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body }));
}

async function serveStatic(res, pathname) {
  let file = path.join(PUB, decodeURIComponent(pathname));
  if (!(file === PUB || file.startsWith(PUB + path.sep))) return send(res, 404, "Not found", "text/plain");
  try {
    if ((await stat(file)).isDirectory()) file = path.join(file, "index.html");
    send(res, 200, await readFile(file), TYPES[path.extname(file)] || "application/octet-stream", agentHeaders(pathname));
  } catch { send(res, 404, "Not found", "text/plain", agentHeaders(pathname)); }
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith("/api/cg/")) return await cg(res, url);
    if (url.pathname.startsWith("/api/jup/")) return await jup(req, res, url);
    if (url.pathname === "/api/rpc") return await rpc(req, res);
    if (url.pathname === "/api/health") return send(res, 200, { coingeckoKey: !!KEY, rpc: RPC.replace(/\?.*$/, "") });
    return await serveStatic(res, url.pathname);
  } catch (e) { send(res, 502, { error: String(e.message || e) }); }
}).listen(PORT, HOST, () => {
  console.log(`Kasa on http://localhost:${PORT}`);
  console.log(KEY ? "Coingecko: using your COINGECKO_API_KEY" : `Coingecko: no key, using ${KIT_PROXY} (demo mode)`);
});
