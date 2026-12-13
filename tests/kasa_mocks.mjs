// Test doubles for everything Kasa reads over the network: its own /api proxies to
// Coingecko, Jupiter and Solana RPC. Nothing here contacts a real service, and no key
// is used. Also maps the page's esm.sh imports to local stand-ins.
import { registerHooks } from "node:module";

/**
 * Map the bare specifiers that index.html's import map sends to esm.sh.
 */
export function useLocalStubs() {
  const stubs = {
    "qrcode": new URL("./stubs/qrcode.mjs", import.meta.url).href,
    "@solana/web3.js": new URL("./stubs/web3.mjs", import.meta.url).href,
  };
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (Object.hasOwn(stubs, specifier)) {
        return { url: stubs[specifier], shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** A valid 32-byte Solana address made of one repeated byte, for made-up test tokens. */
export function fakeMint(byte) {
  let n = 0n;
  for (let i = 0; i < 32; i += 1) n = (n << 8n) | BigInt(byte);
  let out = "";
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  return out;
}

export const WALLET = "4gtnFprfzM2CRtRZeh8BuscNFTKvkvF4Cfzb1uneuAJs";
export const EMPTY_WALLET = "6QJzieMYfp7yr3EdrePaQoG3Ghxs2wM98xSLRu8Xh56U";
export const MERCHANT = "E9LBfA9FkqXnNF86WqN4fQJmDNUEevJruvGUJ1tPDA8E";
export const OTHER_MERCHANT = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
export const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOL_MINT = "So11111111111111111111111111111111111111112";
export const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
export const THIN = fakeMint(101);
export const NOROUTE = fakeMint(102);
export const LOWBAL = fakeMint(103);
export const POOR = fakeMint(104);
export const NOPRICE = fakeMint(105);
export const NFT = fakeMint(106);

/** Coingecko /simple/price: the price of 1 USDC in each fiat. */
export const RATES = { uah: 41.5, eur: 0.92, usd: 1.0 };
export const RATE_UPDATED_AT = 1797000000;

/** Coingecko onchain token data. NOPRICE and NFT are not listed. */
export const TOKENS = {
  [USDC]: { symbol: "USDC", name: "USD Coin", decimals: 6, price: 1, liquidity: 500_000_000, volume: 90_000_000 },
  [SOL_MINT]: { symbol: "SOL", name: "Wrapped SOL", decimals: 9, price: 150, liquidity: 300_000_000, volume: 800_000_000 },
  [BONK]: { symbol: "Bonk", name: "Bonk", decimals: 5, price: 0.00002, liquidity: 2_000_000, volume: 5_000_000 },
  [THIN]: { symbol: "THIN", name: "Thin Test Token", decimals: 6, price: 1, liquidity: 20_000, volume: 1_000 },
  [NOROUTE]: { symbol: "NRT", name: "No Route Token", decimals: 6, price: 2, liquidity: 80_000, volume: 2_000 },
  [LOWBAL]: { symbol: "LOW", name: "Low Balance Token", decimals: 6, price: 1, liquidity: 1_000_000, volume: 50_000 },
  [POOR]: { symbol: "POOR", name: "Poor Token", decimals: 6, price: 0.5, liquidity: 100_000, volume: 9_000 },
};

/** Coingecko token info (safety facts). Tokens not listed answer 404. */
export const INFOS = {
  [SOL_MINT]: { mint_authority: "no", freeze_authority: "no", is_honeypot: "no", holders: { count: 3_000_000 }, gt_score: 92.66 },
  [BONK]: { mint_authority: "no", freeze_authority: "no", is_honeypot: "no", holders: { count: 900_000 }, gt_score: 88.1 },
  [THIN]: { mint_authority: "yes", freeze_authority: "no", is_honeypot: "no", holders: { count: 120 }, gt_score: 31.2 },
};

/** The test wallet: SOL lamports and token accounts (mint, raw amount, decimals, program). */
export const WALLET_SOL = 2_000_000_000; // 2 SOL = $300
export const WALLET_ACCOUNTS = [
  { mint: USDC, amount: "5000000", decimals: 6, program: "spl" }, // 5 USDC
  { mint: BONK, amount: "100000000000", decimals: 5, program: "spl" }, // 1,000,000 BONK = $20
  { mint: THIN, amount: "100000000", decimals: 6, program: "spl" }, // 100 THIN = $100
  { mint: NOROUTE, amount: "50000000", decimals: 6, program: "spl" }, // 50 NRT = $100
  { mint: POOR, amount: "4000000", decimals: 6, program: "spl" }, // 4 POOR = $2
  { mint: NOPRICE, amount: "1000000000", decimals: 6, program: "spl" }, // no Coingecko price
  { mint: NFT, amount: "1", decimals: 0, program: "spl" }, // an NFT: skipped
  { mint: POOR, amount: "0", decimals: 6, program: "spl" }, // an empty account: skipped
  { mint: LOWBAL, amount: "10900000", decimals: 6, program: "spl22" }, // 10.9 LOW, Token-2022
];

/**
 * Jupiter's answers per input mint: the USDC price it trades at and its premium over
 * Coingecko. exactOut false means Jupiter has no exact-out route; route false means none.
 */
export const JUPITER = {
  [SOL_MINT]: { price: 150, premium: 1.003, exactOut: true, route: true },
  [BONK]: { price: 0.00002, premium: 1.033, exactOut: true, route: true },
  [THIN]: { price: 1, premium: 1.0, exactOut: false, route: true },
  [NOROUTE]: { price: 2, premium: 1.0, exactOut: false, route: false },
  [LOWBAL]: { price: 1, premium: 1.006, exactOut: true, route: true },
  [POOR]: { price: 0.5, premium: 1.0, exactOut: true, route: true },
};

/**
 * What the chain shows for payments: set paidUsdc to make the shop's USDC account show
 * one incoming payment.
 */
export const chain = { paidUsdc: 0, signature: "5TestSignatureOfAPaymentThatLandedOnSolanaMainnetXXXXXXXXXXXXXXXXXXX" };

/** Every request the mock answered, for tests that check what was asked. */
export const requests = [];

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function coingecko(path, search) {
  if (path === "/simple/price") {
    const fiat = search.get("vs_currencies");
    if (!Object.hasOwn(RATES, fiat)) return json({ "usd-coin": {} });
    return json({ "usd-coin": { [fiat]: RATES[fiat], last_updated_at: RATE_UPDATED_AT } });
  }
  let m = path.match(/^\/onchain\/networks\/solana\/tokens\/multi\/([A-Za-z0-9,]+)$/);
  if (m) {
    const data = [];
    for (const mint of m[1].split(",")) {
      const t = TOKENS[mint];
      if (!t) continue;
      data.push({ attributes: { address: mint, name: t.name, symbol: t.symbol, decimals: t.decimals, image_url: "missing.png",
        price_usd: String(t.price), total_reserve_in_usd: String(t.liquidity), volume_usd: { h24: String(t.volume) }, coingecko_coin_id: null } });
    }
    return json({ data });
  }
  m = path.match(/^\/onchain\/networks\/solana\/tokens\/([A-Za-z0-9]+)\/info$/);
  if (m) {
    if (!INFOS[m[1]]) return json({ status: { error_message: "not found" } }, 404);
    return json({ data: { attributes: INFOS[m[1]] } });
  }
  return json({ error: "route not allowed" }, 404);
}

function jupiter(search) {
  const mint = search.get("inputMint");
  const amount = Number(search.get("amount"));
  const j = JUPITER[mint];
  if (!j || !j.route) return json({ error: "No routes found" }, 400);
  const decimals = TOKENS[mint].decimals;
  if (search.get("swapMode") === "ExactOut") {
    if (!j.exactOut) return json({ error: "No exact-out route" }, 400);
    const inAmount = Math.ceil((amount / 1e6) / j.price * j.premium * 10 ** decimals);
    return json({ inAmount: String(inAmount), outAmount: String(amount), otherAmountThreshold: String(Math.ceil(inAmount * 1.005)), swapMode: "ExactOut" });
  }
  const outAmount = Math.floor((amount / 10 ** decimals) * j.price / j.premium * 1e6);
  return json({ inAmount: String(amount), outAmount: String(outAmount), otherAmountThreshold: String(Math.floor(outAmount * 0.995)), swapMode: "ExactIn" });
}

function rpcResult(method, params) {
  if (method === "getBalance") return { value: params[0] === WALLET ? WALLET_SOL : 0 };
  if (method === "getTokenAccountsByOwner") {
    if (params[0] !== WALLET) return { value: [] };
    const program = params[1].programId.startsWith("Tokenz") ? "spl22" : "spl";
    return { value: WALLET_ACCOUNTS.filter((a) => a.program === program).map((a) => ({
      account: { data: { parsed: { info: { mint: a.mint, tokenAmount: { amount: a.amount, decimals: a.decimals } } } } },
    })) };
  }
  if (method === "getSignaturesForAddress") {
    return chain.paidUsdc ? [{ signature: chain.signature, err: null, blockTime: Math.floor(Date.now() / 1000) }] : [];
  }
  if (method === "getTransaction") {
    const account = `ata-${MERCHANT.slice(0, 20)}`;
    return {
      meta: {
        preTokenBalances: [{ accountIndex: 0, mint: USDC, uiTokenAmount: { uiAmount: 0 } }],
        postTokenBalances: [{ accountIndex: 0, mint: USDC, uiTokenAmount: { uiAmount: chain.paidUsdc } }],
      },
      transaction: { message: { accountKeys: [{ pubkey: account }] } },
    };
  }
  throw new Error(`Unexpected RPC method ${method}`);
}

/**
 * The fetch the page and the actions see. Relative URLs are Kasa's own /api proxies.
 */
export async function mockFetch(input, init = {}) {
  const url = new URL(String(input), "http://localhost:8080/");
  requests.push(`${init.method || "GET"} ${url.pathname}${url.search}`);
  if (url.pathname.startsWith("/api/cg/")) return coingecko(url.pathname.slice("/api/cg".length), url.searchParams);
  if (url.pathname === "/api/jup/quote") return jupiter(url.searchParams);
  if (url.pathname === "/api/rpc") {
    const msg = JSON.parse(init.body);
    return json({ jsonrpc: "2.0", id: msg.id, result: rpcResult(msg.method, msg.params) });
  }
  throw new Error(`The test fetch does not know ${url.href}. Tests never contact real services.`);
}
