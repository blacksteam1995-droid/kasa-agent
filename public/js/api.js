// Thin clients for the three server proxies. The browser never holds an API key.

export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL_MINT = "So11111111111111111111111111111111111111112";

async function json(r) {
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { throw new Error(`Bad response (${r.status})`); }
  if (!r.ok) throw new Error(j?.status?.error_message || j?.error || `HTTP ${r.status}`);
  return j;
}

// ---------- Coingecko ----------
const cache = new Map();
export async function cg(path, ttlMs = 15_000) {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  const v = await json(await fetch(`/api/cg${path}`));
  cache.set(path, { t: Date.now(), v });
  return v;
}

/** Price of 1 USDC in a fiat currency, from Coingecko /simple/price. */
export async function usdcIn(fiat) {
  const j = await cg(`/simple/price?ids=usd-coin&vs_currencies=${fiat}&include_last_updated_at=true`);
  const p = j?.["usd-coin"]?.[fiat];
  if (!p) throw new Error(`No ${fiat.toUpperCase()} rate`);
  return { price: p, updatedAt: j["usd-coin"].last_updated_at };
}

/** Token data for many Solana mints at once: price, liquidity, logo. /onchain/networks/solana/tokens/multi */
export async function tokensMulti(mints) {
  const out = {};
  for (let i = 0; i < mints.length; i += 30) {
    const chunk = mints.slice(i, i + 30);
    const j = await cg(`/onchain/networks/solana/tokens/multi/${chunk.join(",")}`);
    for (const d of j.data || []) {
      const a = d.attributes;
      out[a.address] = {
        mint: a.address, name: a.name, symbol: a.symbol, decimals: a.decimals, image: a.image_url,
        priceUsd: Number(a.price_usd) || 0, liquidityUsd: Number(a.total_reserve_in_usd) || 0,
        volume24h: Number(a.volume_usd?.h24) || 0, coinId: a.coingecko_coin_id,
      };
    }
  }
  return out;
}

/** Security facts for one token: mint/freeze authority, holders. /onchain/networks/solana/tokens/{addr}/info */
export async function tokenInfo(mint) {
  try {
    const j = await cg(`/onchain/networks/solana/tokens/${mint}/info`, 300_000);
    return j?.data?.attributes || null;
  } catch { return null; }
}

// ---------- Solana RPC ----------
let rpcId = 0;
export async function rpc(method, params) {
  const j = await json(await fetch("/api/rpc", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  }));
  if (j.error) throw new Error(j.error.message || "RPC error");
  return j.result;
}

/** All fungible balances of a wallet, SOL included. */
export async function walletBalances(owner) {
  const [sol, spl, spl22] = await Promise.all([
    rpc("getBalance", [owner, { commitment: "confirmed" }]),
    rpc("getTokenAccountsByOwner", [owner, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }, { encoding: "jsonParsed" }]),
    rpc("getTokenAccountsByOwner", [owner, { programId: "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" }, { encoding: "jsonParsed" }]).catch(() => ({ value: [] })),
  ]);
  const byMint = { [SOL_MINT]: { mint: SOL_MINT, raw: BigInt(sol.value), decimals: 9, native: true } };
  for (const a of [...spl.value, ...spl22.value]) {
    const info = a.account.data.parsed.info;
    const amt = info.tokenAmount;
    if (amt.amount === "0" || amt.decimals === 0) continue; // skip empty accounts and NFTs
    const prev = byMint[info.mint];
    byMint[info.mint] = { mint: info.mint, raw: (prev?.raw || 0n) + BigInt(amt.amount), decimals: amt.decimals };
  }
  return Object.values(byMint);
}

// ---------- Jupiter ----------
export async function jupQuoteExactOut(inputMint, outRaw, slippageBps = 50) {
  const q = new URLSearchParams({ inputMint, outputMint: USDC, amount: String(outRaw), swapMode: "ExactOut", slippageBps: String(slippageBps) });
  return json(await fetch(`/api/jup/quote?${q}`));
}

export async function jupQuoteExactIn(inputMint, inRaw, slippageBps = 50) {
  const q = new URLSearchParams({ inputMint, outputMint: USDC, amount: String(inRaw), swapMode: "ExactIn", slippageBps: String(slippageBps) });
  return json(await fetch(`/api/jup/quote?${q}`));
}

export async function jupSwapTx(quoteResponse, userPublicKey, destinationTokenAccount) {
  const j = await json(await fetch("/api/jup/swap", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ quoteResponse, userPublicKey, destinationTokenAccount, wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true, prioritizationFeeLamports: "auto" }),
  }));
  if (!j.swapTransaction) throw new Error(j.error || "Jupiter did not return a transaction");
  return j.swapTransaction;
}
