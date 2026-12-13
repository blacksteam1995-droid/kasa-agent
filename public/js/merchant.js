import QRCode from "qrcode";
import { usdcIn } from "./api.js";
import { isAddress, connectWallet, newReference, solanaPayUrl } from "./sol.js";
import { FIATS, FIAT_CODES, fmtFiat, fmtNum, payLink, usdcOwed, watchPayment, short } from "./invoice.js";

const $ = (id) => document.getElementById(id);
const store = { get: (k, d) => localStorage.getItem("kasa." + k) ?? d, set: (k, v) => localStorage.setItem("kasa." + k, v) };

// ---------- form ----------
$("fiat").innerHTML = FIATS.map(([c]) => `<option value="${c}">${c.toUpperCase()}</option>`).join("");
$("fiat").value = store.get("fiat", "uah");
$("merchant").value = store.get("merchant", "");
$("label").value = store.get("label", "");

async function showRate() {
  const fiat = $("fiat").value, amt = Number($("amount").value);
  try {
    const { price } = await usdcIn(fiat);
    $("rate").textContent = amt > 0
      ? `= ${fmtNum(amt / price, 6)} USDC · 1 USDC = ${fmtFiat(price, fiat)} (Coingecko)`
      : `1 USDC = ${fmtFiat(price, fiat)} (Coingecko)`;
  } catch (e) { $("rate").textContent = `Rate unavailable: ${e.message}`; }
}
$("fiat").addEventListener("change", () => { store.set("fiat", $("fiat").value); showRate(); });
$("amount").addEventListener("input", showRate);
showRate();

$("connect").addEventListener("click", async () => {
  try { $("merchant").value = await connectWallet(); } catch (e) { fail(e.message); }
});

function fail(msg) { $("formErr").textContent = msg; $("formErr").classList.remove("hidden"); }

// ---------- invoice ----------
/**
 * The merchant page's state and operations. The page's own form and buttons call these
 * methods, and so does the assistant (site-actions.js), so both follow one set of rules.
 * Operations refuse bad input by returning {ok: false, reason, field} before changing
 * anything. They never move focus or reset the form: the page's handlers do that.
 */
class MerchantPage {
  constructor() {
    this.invoice = null; // the invoice shown in the right-hand panel
    this.link = "";
    this.owed = 0;
    this.paid = null;
    this.stopWatch = null;
    this.tick = null;
  }

  /**
   * Check an invoice request with the page's rules and change nothing.
   *
   * @param input {amount, fiat, merchant, label, memo, replaceCurrent}
   * @return {ok: true, invoice, rawLabel} or {ok: false, reason, field}
   */
  checkInvoice(input) {
    const amount = Number(input.amount);
    const fiat = input.fiat ?? "uah";
    const merchant = String(input.merchant ?? "").trim();
    const rawLabel = String(input.label ?? "").trim();
    const memo = String(input.memo ?? "").trim();
    if (!(amount > 0)) return { ok: false, reason: "Enter an amount.", field: "amount" };
    if (!FIAT_CODES.includes(fiat)) return { ok: false, reason: `Kasa does not price in "${fiat}". Use one of: ${FIAT_CODES.join(", ")}.`, field: "fiat" };
    if (!isAddress(merchant)) return { ok: false, reason: "That doesn't look like a Solana wallet address.", field: "merchant" };
    // The page's inputs have maxlength 40 and 60.
    if (rawLabel.length > 40) return { ok: false, reason: "The shop name can have at most 40 characters.", field: "label" };
    if (memo.length > 60) return { ok: false, reason: "The note can have at most 60 characters.", field: "memo" };
    if (this.invoice && !input.replaceCurrent) {
      return { ok: false, reason: `An invoice for ${fmtFiat(this.invoice.amount, this.invoice.fiat)} is already open on this page (${this.paid ? "paid" : "waiting for payment"}). Press "New payment" first, or ask to replace it.`, field: "replaceCurrent" };
    }
    return { ok: true, rawLabel, invoice: { amount, fiat, merchant, label: rawLabel || "Kasa", memo } };
  }

  /**
   * Create a payment, as the "Create payment" button does: show the QR codes and the
   * customer link, and watch the shop's USDC account for the payment. Nothing is signed
   * or sent; the customer pays from their own wallet.
   */
  async createInvoice(input) {
    const check = this.checkInvoice(input);
    if (!check.ok) return check;
    const inv = { ...check.invoice, reference: newReference(), createdAt: Math.floor(Date.now() / 1000) };
    store.set("merchant", inv.merchant); store.set("label", check.rawLabel);
    $("formErr").classList.add("hidden"); // never leave an old error next to a new invoice
    try { await this.render(inv); } catch (e) { return { ok: false, reason: e.message || String(e) }; }
    return { ok: true, invoice: this.invoiceState() };
  }

  async render(inv) {
    this.stopWatch?.(); clearInterval(this.tick);
    const link = payLink(inv);
    $("invTo").textContent = `${inv.label}${inv.memo ? " · " + inv.memo : ""} → ${short(inv.merchant)}`;
    $("invFiat").textContent = fmtFiat(inv.amount, inv.fiat);
    $("link").value = link;
    $("qrPay").src = await QRCode.toDataURL(link, { margin: 1, width: 380, errorCorrectionLevel: "M" });

    // The USDC amount follows the live rate until the customer pays; refresh it every 30 s.
    let owed = 0;
    const refresh = async () => {
      const { price } = await usdcIn(inv.fiat);
      const next = usdcOwed(inv, price);
      if (next === owed) return;
      owed = next; this.owed = owed;
      $("invUsdc").textContent = `= ${fmtNum(owed, 8)} USDC at today's Coingecko rate`;
      const sp = solanaPayUrl({ merchant: inv.merchant, usdc: owed.toFixed(6).replace(/\.?0+$/, ""), reference: inv.reference, label: inv.label, message: inv.memo || `${fmtFiat(inv.amount, inv.fiat)} at ${inv.label}` });
      $("qrSp").src = await QRCode.toDataURL(sp, { margin: 1, width: 380, errorCorrectionLevel: "M" });
    };
    await refresh();
    this.tick = setInterval(() => refresh().catch(() => {}), 30_000);
    this.invoice = inv; this.link = link; this.paid = null;

    $("empty").classList.add("hidden"); $("inv").classList.remove("hidden");
    $("status").classList.remove("paid"); $("statusText").textContent = "Waiting for payment…";
    $("status").querySelector(".dot")?.classList.remove("hidden");
    $("paidKv").classList.add("hidden");

    this.stopWatch = watchPayment({
      merchant: inv.merchant, sinceSec: inv.createdAt, minUsdc: () => owed * 0.98,
      onPaid: ({ signature, usdc }) => {
        clearInterval(this.tick);
        this.paid = { signature, usdc };
        $("status").classList.add("paid");
        $("status").querySelector(".dot")?.classList.add("hidden");
        $("statusText").textContent = `Paid · ${fmtNum(usdc, 8)} USDC received`;
        $("paidKv").innerHTML = `<dt>Invoice</dt><dd>${fmtFiat(inv.amount, inv.fiat)}</dd>
          <dt>Received</dt><dd>${fmtNum(usdc, 8)} USDC</dd>
          <dt>Transaction</dt><dd><a href="https://solscan.io/tx/${signature}" target="_blank" rel="noopener">${short(signature)}</a></dd>`;
        $("paidKv").classList.remove("hidden");
        try { new Audio("data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=").play(); } catch {}
      },
    });
  }

  /** Close the shown invoice, as "New payment" does, without touching the form. */
  clear() {
    this.stopWatch?.(); clearInterval(this.tick);
    this.stopWatch = null; this.tick = null;
    this.invoice = null; this.link = ""; this.owed = 0; this.paid = null;
    $("inv").classList.add("hidden"); $("empty").classList.remove("hidden");
  }

  /** The shown invoice as plain JSON, or null. */
  invoiceState() {
    const inv = this.invoice;
    if (!inv) return null;
    return {
      amount: inv.amount, fiat: inv.fiat, amountText: fmtFiat(inv.amount, inv.fiat),
      shopName: inv.label, memo: inv.memo, merchantWallet: inv.merchant,
      usdcOwed: this.owed, usdcText: `${fmtNum(this.owed, 8)} USDC at today's Coingecko rate`,
      customerPaymentLink: this.link,
      status: this.paid ? "paid" : "waiting for payment",
      paid: this.paid ? { usdcReceived: this.paid.usdc, transaction: `https://solscan.io/tx/${this.paid.signature}` } : null,
      createdAt: new Date(inv.createdAt * 1000).toISOString(),
    };
  }

  /** What the page shows: the open invoice, the form's draft and the live rate. */
  async getState() {
    const amount = Number($("amount").value);
    const form = {
      amount: amount > 0 ? amount : null, fiat: $("fiat").value,
      merchantWallet: $("merchant").value.trim(), shopName: $("label").value.trim(), memo: $("memo").value.trim(),
    };
    const fiat = this.invoice?.fiat || form.fiat || "uah";
    let rate;
    try {
      const { price, updatedAt } = await usdcIn(fiat);
      rate = { fiat, text: `1 USDC = ${fmtFiat(price, fiat)} on Coingecko`, usdcPriceInFiat: price, updatedAt: updatedAt ? new Date(updatedAt * 1000).toISOString() : null };
    } catch (e) { rate = { fiat, error: `Rate unavailable: ${e.message}` }; }
    return { invoice: this.invoiceState(), form, rate, supportedCurrencies: FIAT_CODES };
  }
}

export const App = { page: new MerchantPage() };

$("form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  $("formErr").classList.add("hidden");
  $("create").disabled = true;
  try {
    // The page's own button replaces an open invoice, as it always has.
    const r = await App.page.createInvoice({
      amount: $("amount").value, fiat: $("fiat").value, merchant: $("merchant").value,
      label: $("label").value, memo: $("memo").value, replaceCurrent: true,
    });
    if (!r.ok) fail(r.reason);
  } finally { $("create").disabled = false; }
});

$("copyBtn").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("link").value);
  $("copyBtn").textContent = "Copied"; setTimeout(() => ($("copyBtn").textContent = "Copy link"), 1500);
});
$("again").addEventListener("click", () => {
  App.page.clear();
  $("amount").value = ""; $("memo").value = ""; $("amount").focus(); showRate();
});
