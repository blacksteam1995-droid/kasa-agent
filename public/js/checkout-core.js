// Kasa's checkout rules, shared by the customer page (pay.js), the assistant's actions
// (site-actions.js) and the action bridge other agent sites call (bridge/bridge-actions.js).
//
// These functions were moved out of pay.js unchanged in behaviour: how a wallet's tokens
// are priced and ranked, how a Jupiter quote is sized, and the fair-price, liquidity and
// safety labels the checkout shows. This module imports no Solana SDK and touches no
// page, so it also runs in the bridge's hidden frame.
import { USDC, usdcIn, tokensMulti, tokenInfo, walletBalances, jupQuoteExactOut, jupQuoteExactIn } from "./api.js";
import { fmtFiat, fmtNum, fmtUsd, short, usdcOwed } from "./fiat.js";

export const SOL_RESERVE = 5_000_000n; // keep 0.005 SOL for fees and rent
export const MAX_QUOTES = 8;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- addresses ----------
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/**
 * The same test as sol.js isAddress (web3.js PublicKey plus the base58 pattern), without
 * loading the Solana SDK: base58 text of 32 to 44 characters that decodes to at most 32 bytes.
 */
export function isSolanaAddress(s) {
  if (typeof s !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  let n = 0n;
  for (const c of s) n = n * 58n + BigInt(B58.indexOf(c));
  let bytes = 0;
  while (n > 0n) { n >>= 8n; bytes += 1; }
  return bytes <= 32;
}

// ---------- invoice amount ----------
/** What the shop is owed in USDC for an amount in a fiat currency, at Coingecko's rate. */
export async function invoiceRate(amount, fiat) {
  const { price, updatedAt } = await usdcIn(fiat);
  const owed = usdcOwed({ amount }, price);
  return { price, updatedAt, owed, owedRaw: BigInt(Math.round(owed * 1e6)) };
}

// ---------- wallet options ----------
/** Every token in a wallet with its Coingecko price and value, largest value first. */
export function toOptions(balances, meta) {
  return balances.map((b) => {
    const m = meta[b.mint] || {};
    const ui = Number(b.raw) / 10 ** b.decimals;
    return { ...b, ...m, decimals: b.decimals, ui, valueUsd: ui * (m.priceUsd || 0), symbol: m.symbol || (b.native ? "SOL" : short(b.mint)) };
  }).filter((o) => o.ui > 0).sort((a, b) => b.valueUsd - a.valueUsd);
}

/**
 * Read a wallet's balances, price them on Coingecko and quote each token worth enough on
 * Jupiter. This is what the checkout does when a wallet is connected or previewed.
 */
export async function loadPaymentOptions(owner, owed, owedRaw) {
  const bal = await walletBalances(owner);
  const meta = await tokensMulti([...new Set([USDC, ...bal.map((b) => b.mint)])]); // Coingecko: price, liquidity, logo
  const usdcUsd = meta[USDC]?.priceUsd || 1;
  const owedUsd = owed * usdcUsd;
  const options = toOptions(bal, meta);
  const candidates = options.filter((o) => o.priceUsd > 0 && o.valueUsd >= owedUsd * 0.98 && o.mint !== USDC).slice(0, MAX_QUOTES);
  // Two quotes at a time keeps us under Jupiter's free rate limit.
  for (let i = 0; i < candidates.length; i += 2) await Promise.all(candidates.slice(i, i + 2).map((o) => quoteOption(o, owed, owedRaw, usdcUsd)));
  const usdc = options.find((o) => o.mint === USDC);
  if (usdc) { usdc.direct = true; usdc.inRaw = owedRaw; usdc.maxRaw = owedRaw; usdc.costPct = 0; usdc.enough = usdc.raw >= owedRaw; }
  return { usdcUsd, options };
}

/**
 * Exact-out first: the shop gets exactly what it's owed. Some markets (tokenized stocks, many
 * Token-2022 assets) have no exact-out route, so we fall back to exact-in and size the input from
 * Coingecko's price until the guaranteed minimum output covers the invoice.
 */
export async function quoteOption(o, owed, owedRaw, usdcUsd) {
  try {
    let q = await jupQuoteExactOut(o.mint, owedRaw, 50).catch(() => null);
    if (!q?.inAmount) { await sleep(700); q = await jupQuoteExactOut(o.mint, owedRaw, 50).catch(() => null); }
    if (q?.inAmount) {
      o.mode = "exactOut"; o.quote = q;
      o.inRaw = BigInt(q.inAmount); o.maxRaw = BigInt(q.otherAmountThreshold);
    } else {
      if (!o.priceUsd) throw new Error("no price");
      let inRaw = BigInt(Math.ceil(((owed * usdcUsd) / o.priceUsd) * 1.006 * 10 ** o.decimals));
      for (let i = 0; i < 4; i++) {
        q = await jupQuoteExactIn(o.mint, inRaw, 50);
        const minOut = BigInt(q.otherAmountThreshold);
        if (minOut >= owedRaw) break;
        inRaw = (inRaw * owedRaw * 1003n) / (minOut * 1000n) + 1n; // scale up by the shortfall plus a hair
        await sleep(300);
      }
      if (BigInt(q.otherAmountThreshold) < owedRaw) throw new Error("can't cover invoice");
      o.mode = "exactIn"; o.quote = q;
      o.inRaw = BigInt(q.inAmount); o.maxRaw = o.inRaw; o.minOut = BigInt(q.otherAmountThreshold);
    }
    const inUi = Number(o.inRaw) / 10 ** o.decimals;
    o.inUsd = inUi * o.priceUsd;
    o.costPct = ((o.inUsd - owed * usdcUsd) / (owed * usdcUsd)) * 100; // what the swap costs vs Coingecko's market price
    o.enough = o.raw - (o.native ? SOL_RESERVE : 0n) >= o.maxRaw;
    o.noRoute = false;
  } catch { o.noRoute = true; o.enough = false; }
}

// ---------- labels the checkout shows ----------
export const liq = (o) => !o.liquidityUsd ? ["grey", "No liquidity data"] : o.liquidityUsd >= 1e6 ? ["", `Deep market · ${fmtUsd(o.liquidityUsd)}`] : o.liquidityUsd >= 5e4 ? ["", `Liquidity ${fmtUsd(o.liquidityUsd)}`] : ["warn", `Thin market · ${fmtUsd(o.liquidityUsd)}`];
export const cost = (o) => o.direct ? ["", "No conversion"] : o.costPct <= 1 ? ["", `Fair price · ${fmtNum(Math.max(o.costPct, 0), 2)}% vs Coingecko`] : o.costPct <= 3 ? ["warn", `Costs ${fmtNum(o.costPct, 2)}% extra`] : ["bad", `Costs ${fmtNum(o.costPct, 2)}% extra`];
/** 0 = can pay, 1 = quoted but balance too low, 2 = no swap route, 3 = not quoted. */
export const rank = (o) => (o.inRaw !== undefined && o.enough ? 0 : o.inRaw !== undefined ? 1 : o.noRoute ? 2 : 3);
export const sortOptions = (options) => [...options].sort((a, b) => rank(a) - rank(b) || (a.costPct ?? 99) - (b.costPct ?? 99) || b.valueUsd - a.valueUsd);

/** The checkout's safety check from Coingecko's token info, or null without info. */
export function safetyCheck(info) {
  if (!info) return null;
  const risky = info.mint_authority === "yes" || info.freeze_authority === "yes" || info.is_honeypot === "yes";
  return {
    risky,
    title: risky ? "Token has open admin powers" : "No admin powers on this token",
    detail: `Mint authority: ${info.mint_authority ?? "?"} · freeze authority: ${info.freeze_authority ?? "?"}${info.holders?.count ? ` · ${fmtNum(info.holders.count, 3)} holders` : ""}${info.gt_score ? ` · GT score ${Math.round(info.gt_score)}/100` : ""}`,
  };
}

/** Why a token in the list cannot pay, in the checkout's own words. */
export function unusableReason(o) {
  if (o.inRaw !== undefined && !o.enough) return "Balance too low";
  if (o.noRoute) return "Can't convert to USDC right now (no swap route)";
  return o.priceUsd ? `Worth ${fmtUsd(o.valueUsd)}: not enough` : "No Coingecko price";
}

// ---------- the assistant's view (plain JSON, no BigInt) ----------
const ui = (raw, decimals) => Number(raw) / 10 ** decimals;
const safetyFields = (info) => {
  const check = safetyCheck(info);
  if (!check) return { available: false, text: "Coingecko safety data unavailable for this token." };
  return {
    available: true, risky: check.risky, text: `${check.title}. ${check.detail}`,
    mintAuthority: info.mint_authority ?? null, freezeAuthority: info.freeze_authority ?? null,
    honeypot: info.is_honeypot ?? null, holders: info.holders?.count ?? null, gtScore: info.gt_score == null ? null : Math.round(info.gt_score),
  };
};

/**
 * Which tokens in a wallet can pay an amount in a fiat currency, with the checkout's
 * fair-price, liquidity and safety checks. Reads public onchain data only; signs nothing.
 */
export async function quotePaymentOptions({ wallet, amount, fiat = "uah", safety = true }) {
  const address = String(wallet || "").trim();
  if (!isSolanaAddress(address)) return { ok: false, reason: "That doesn't look like a Solana address.", field: "wallet" };
  if (!(Number(amount) > 0)) return { ok: false, reason: "Enter an amount.", field: "amount" };
  const rate = await invoiceRate(Number(amount), fiat);
  const { usdcUsd, options } = await loadPaymentOptions(address, rate.owed, rate.owedRaw);
  const sorted = sortOptions(options);
  const usable = sorted.filter((o) => rank(o) === 0);
  const infos = {};
  if (safety) {
    const risky = usable.filter((o) => !o.direct);
    for (let i = 0; i < risky.length; i += 2) {
      await Promise.all(risky.slice(i, i + 2).map(async (o) => { infos[o.mint] = await tokenInfo(o.mint); }));
    }
  }
  const canPay = usable.map((o) => {
    const [costLevel, costText] = cost(o);
    const [liqLevel, liqText] = liq(o);
    const entry = {
      symbol: o.symbol, mint: o.mint,
      pay: `${fmtNum(ui(o.inRaw, o.decimals), 6)} ${o.symbol}`,
      payAmount: ui(o.inRaw, o.decimals),
      approxUsd: fmtUsd(o.direct ? rate.owed * usdcUsd : o.inUsd),
      balance: `${fmtNum(o.ui, 6)} ${o.symbol}`,
      route: o.direct ? "Direct USDC transfer" : o.mode === "exactIn" ? "Jupiter swap (exact-in)" : "Jupiter swap (exact-out)",
      priceCheck: { level: costLevel || "ok", text: costText, costPctVsCoingecko: Number((o.costPct ?? 0).toFixed(3)) },
      liquidity: { level: o.direct ? "ok" : liqLevel || "ok", text: o.direct ? "USDC" : liqText, usd: o.liquidityUsd || 0 },
    };
    if (o.mode === "exactIn") entry.shopGetsAtLeast = `${fmtNum(Number(o.minOut) / 1e6, 8)} USDC`;
    else if (!o.direct) entry.atMost = `${fmtNum(ui(o.maxRaw, o.decimals), 6)} ${o.symbol}`;
    if (!o.direct) entry.safety = safety ? safetyFields(infos[o.mint]) : { available: false, text: "Not checked." };
    return entry;
  });
  const cannot = sorted.filter((o) => rank(o) !== 0);
  const cannotPay = cannot.slice(0, 15).map((o) => {
    const entry = { symbol: o.symbol, mint: o.mint, balance: `${fmtNum(o.ui, 6)} ${o.symbol}`, reason: unusableReason(o) };
    if (o.inRaw !== undefined) entry.needs = `${fmtNum(ui(o.maxRaw, o.decimals), 6)} ${o.symbol}`;
    return entry;
  });
  return {
    ok: true,
    wallet: address,
    invoice: {
      amount: Number(amount), fiat, amountText: fmtFiat(Number(amount), fiat),
      shopReceives: `${fmtNum(rate.owed, 8)} USDC`, usdcOwed: rate.owed,
      rate: `1 USDC = ${fmtFiat(rate.price, fiat)} on Coingecko`,
      rateUpdatedAt: rate.updatedAt ? new Date(rate.updatedAt * 1000).toISOString() : null,
    },
    canPay,
    cannotPay,
    cannotPayNotListed: Math.max(0, cannot.length - cannotPay.length),
    checkedAt: new Date().toISOString(),
    note: "Quotes move every few seconds; the checkout re-quotes before payment (max slippage 0.5%). Nothing was signed or sent. Paying needs the wallet owner to open the payment link and approve in their own wallet.",
  };
}

/**
 * Price, liquidity and safety facts for one Solana token, and whether Kasa's checkout
 * can take it. Reads public Coingecko onchain data only.
 */
export async function checkToken({ mint }) {
  const address = String(mint || "").trim();
  if (!isSolanaAddress(address)) return { ok: false, reason: "That doesn't look like a Solana token address (mint).", field: "mint" };
  const meta = (await tokensMulti([address]))[address];
  if (!meta || !meta.priceUsd) {
    return {
      ok: true, mint: address, found: Boolean(meta), symbol: meta?.symbol || null, name: meta?.name || null,
      verdict: "not usable",
      verdictText: "No Coingecko price, so Kasa's checkout shows this token but does not let it pay. Look-alike tokens with no market show up this way.",
    };
  }
  const info = address === USDC ? null : await tokenInfo(address);
  const [liqLevel, liqText] = liq(meta);
  const safety = address === USDC ? { available: true, risky: false, text: "USDC is paid directly, with no conversion." } : safetyFields(info);
  const warnings = [];
  if (safety.risky) warnings.push("open admin powers (mint/freeze authority or honeypot flag)");
  if (liqLevel === "warn") warnings.push("thin market");
  if (liqLevel === "grey") warnings.push("no liquidity data");
  if (!safety.available) warnings.push("safety data unavailable");
  return {
    ok: true, mint: address, found: true, symbol: meta.symbol, name: meta.name,
    priceUsd: meta.priceUsd, price: `${fmtUsd(meta.priceUsd)} on Coingecko`,
    liquidity: { level: liqLevel || "ok", text: liqText, usd: meta.liquidityUsd },
    volume24hUsd: meta.volume24h,
    safety,
    verdict: warnings.length ? "usable, with warnings" : "passes Kasa's checks",
    verdictText: warnings.length
      ? `Kasa's checkout accepts it, but flags: ${warnings.join("; ")}.`
      : "Kasa's checkout accepts it with no warnings: it has a Coingecko price, enough liquidity and no open admin powers.",
    fairPriceNote: "The fair-price check depends on the amount; it compares a live Jupiter quote with Coingecko's price at payment time.",
  };
}
