// Fiat currencies and number formatting. Pure functions with no browser or Solana
// dependencies, so the page, the assistant's actions and the action bridge share them.
// Moved out of invoice.js unchanged; invoice.js re-exports them.

export const FIATS = [
  ["uah", "₴", "Ukrainian hryvnia"], ["usd", "$", "US dollar"], ["eur", "€", "Euro"], ["pln", "zł", "Polish złoty"],
  ["gbp", "£", "British pound"], ["ngn", "₦", "Nigerian naira"], ["php", "₱", "Philippine peso"], ["try", "₺", "Turkish lira"],
  ["inr", "₹", "Indian rupee"], ["brl", "R$", "Brazilian real"], ["idr", "Rp", "Indonesian rupiah"], ["vnd", "₫", "Vietnamese dong"],
  ["cad", "C$", "Canadian dollar"], ["aud", "A$", "Australian dollar"], ["myr", "RM", "Malaysian ringgit"],
];
export const FIAT_CODES = FIATS.map(([c]) => c);
export const fiatSymbol = (f) => (FIATS.find((x) => x[0] === f) || [, f.toUpperCase()])[1];

export function fmtFiat(amount, fiat) {
  const n = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2, minimumFractionDigits: amount % 1 ? 2 : 0 }).format(amount);
  return `${n} ${fiatSymbol(fiat)}`;
}
export const fmtNum = (n, d = 6) => new Intl.NumberFormat("en-US", { maximumSignificantDigits: d }).format(n);
export const fmtUsd = (n) => (n >= 1e6 ? `$${fmtNum(n / 1e6, 3)}M` : n >= 1e3 ? `$${fmtNum(n / 1e3, 3)}K` : `$${fmtNum(n, 3)}`);
export const short = (a) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/** USDC units owed for an invoice right now. */
export const usdcOwed = (inv, usdcPriceInFiat) => Math.ceil((inv.amount / usdcPriceInFiat) * 1e6) / 1e6;
