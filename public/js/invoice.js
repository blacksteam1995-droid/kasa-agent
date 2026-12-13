// Invoices live in the URL (no database): base64url(JSON).
import { rpc, USDC } from "./api.js";
import { ata } from "./sol.js";

// Currencies and formatting live in fiat.js (no Solana imports), so the assistant's
// action bridge can use them too. Re-exported here for the page scripts.
export { FIATS, FIAT_CODES, fiatSymbol, fmtFiat, fmtNum, fmtUsd, short, usdcOwed } from "./fiat.js";

const b64u = {
  enc: (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  dec: (s) => decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/")))),
};

/** { amount, fiat, merchant, label, memo, reference, createdAt } */
export const encodeInvoice = (inv) => b64u.enc(JSON.stringify({ v: 1, ...inv }));
export function decodeInvoice(s) {
  try { const o = JSON.parse(b64u.dec(s)); return o && o.v === 1 && o.merchant && o.amount > 0 ? o : null; } catch { return null; }
}
export const payLink = (inv) => `${location.origin}/pay.html#${encodeInvoice(inv)}`;

/**
 * Watches the merchant's USDC account for an incoming payment of at least `minUsdc`
 * made after `sinceSec`. Works for direct USDC transfers, Solana Pay QR payments and
 * Jupiter swaps that deliver USDC to the merchant.
 */
export function watchPayment({ merchant, minUsdc, sinceSec, onPaid, intervalMs = 4000 }) {
  const account = ata(merchant).toBase58();
  const seen = new Set();
  let stop = false;
  (async function loop() {
    while (!stop) {
      try {
        const sigs = await rpc("getSignaturesForAddress", [account, { limit: 15, commitment: "confirmed" }]);
        for (const s of sigs) {
          if (seen.has(s.signature) || s.err || (s.blockTime && s.blockTime < sinceSec - 5)) continue;
          seen.add(s.signature);
          const tx = await rpc("getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
          const got = usdcDelta(tx, account);
          const min = typeof minUsdc === "function" ? minUsdc() : minUsdc;
          if (got > 0 && got >= min * 0.999) { onPaid({ signature: s.signature, usdc: got, blockTime: s.blockTime }); stop = true; return; }
        }
      } catch (e) { console.warn("watch", e.message); }
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  })();
  return () => { stop = true; };
}

function usdcDelta(tx, account) {
  if (!tx?.meta) return 0;
  const keys = tx.transaction.message.accountKeys.map((k) => (k.pubkey || k).toString());
  const idx = keys.indexOf(account);
  if (idx < 0) return 0;
  const pick = (arr) => Number(arr?.find((b) => b.accountIndex === idx && b.mint === USDC)?.uiTokenAmount?.uiAmount || 0);
  return pick(tx.meta.postTokenBalances) - pick(tx.meta.preTokenBalances);
}
