import QRCode from "qrcode";
import { tokenInfo, jupSwapTx, rpc } from "./api.js";
import { isAddress, connectWallet, ata, accountExists, buildUsdcTransfer, txFromBase64, signAndSend, solanaPayUrl } from "./sol.js";
import { decodeInvoice, fmtFiat, fmtNum, fmtUsd, short } from "./invoice.js";
// The checkout's rules (pricing, quotes, labels) live in checkout-core.js, which the
// assistant's actions and the action bridge reuse.
import { invoiceRate, loadPaymentOptions, quoteOption, liq, cost, rank, sortOptions, safetyCheck } from "./checkout-core.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const inv = decodeInvoice(location.hash.slice(1));
if (!inv) { $("bad").classList.remove("hidden"); throw new Error("bad invoice"); }
$("main").classList.remove("hidden");
$("to").textContent = `Pay ${inv.label}${inv.memo ? " · " + inv.memo : ""}`;
$("fiat").textContent = fmtFiat(inv.amount, inv.fiat);
document.title = `Pay ${fmtFiat(inv.amount, inv.fiat)} · ${inv.label}`;

let owed = 0, owedRaw = 0n, usdcUsd = 1, owner = null, canSign = false, options = [], selected = null, refreshTimer = null;

async function loadRate() {
  const rate = await invoiceRate(inv.amount, inv.fiat);
  const price = rate.price;
  owed = rate.owed;
  owedRaw = rate.owedRaw;
  $("usdc").textContent = `${inv.label} receives ${fmtNum(owed, 8)} USDC · 1 USDC = ${fmtFiat(price, inv.fiat)} on Coingecko`;
  const sp = solanaPayUrl({ merchant: inv.merchant, usdc: owed.toFixed(6).replace(/\.?0+$/, ""), reference: inv.reference, label: inv.label, message: inv.memo || fmtFiat(inv.amount, inv.fiat) });
  $("qrSp").src = await QRCode.toDataURL(sp, { margin: 1, width: 380 });
}
loadRate().catch((e) => showErr(e.message));

function showErr(m) { $("err").textContent = m; $("err").classList.toggle("hidden", !m); }

// ---------- wallet ----------
$("connect").addEventListener("click", async () => {
  try { owner = await connectWallet(); canSign = true; await loadWallet(); } catch (e) { showErr(e.message); }
});
$("peekBtn").addEventListener("click", async () => {
  const a = $("peek").value.trim();
  if (!isAddress(a)) return showErr("That doesn't look like a Solana address.");
  owner = a; canSign = false; await loadWallet();
});

async function loadWallet() {
  showErr("");
  $("who").textContent = `${canSign ? "Connected" : "Previewing"} ${short(owner)} · finding tokens you can pay with…`;
  $("who").classList.remove("hidden");
  $("connectBox").classList.add("hidden");
  $("tokens").innerHTML = "";
  if (!owed) await loadRate();

  // Balances over RPC, Coingecko prices and Jupiter quotes (checkout-core.js).
  ({ usdcUsd, options } = await loadPaymentOptions(owner, owed, owedRaw));

  const n = options.filter((o) => o.enough).length;
  $("who").textContent = `${canSign ? "Connected" : "Previewing"} ${short(owner)} · ${n ? `${n} way${n > 1 ? "s" : ""} to pay` : "no token with enough balance"}`;
  renderList();
  if (!canSign) {
    const c = document.createElement("button"); c.className = "big"; c.textContent = "Connect a wallet to pay";
    c.onclick = () => $("connect").click(); $("tokens").after(c);
  }
}

// Exact-out first, exact-in fallback: see quoteOption in checkout-core.js.
const quote = (o) => quoteOption(o, owed, owedRaw, usdcUsd);

// ---------- list ----------
// liq(), cost() and rank() are the checkout's labels from checkout-core.js.

function renderList() {
  const sorted = sortOptions(options);
  const shown = sorted.filter((o) => rank(o) < 2).concat(sorted.filter((o) => rank(o) >= 2).slice(0, 4));
  $("tokens").innerHTML = shown.map((o) => {
    const img = o.image && !/missing/.test(o.image) ? `<img src="${esc(o.image)}" alt="">` : `<span class="ph"></span>`;
    let right, badges = [];
    if (o.inRaw !== undefined) {
      right = `<div class="pay">${fmtNum(Number(o.inRaw) / 10 ** o.decimals, 6)} ${esc(o.symbol)}</div><div class="bal">≈ ${fmtUsd(o.direct ? owed * usdcUsd : o.inUsd)}</div>`;
      badges = [cost(o), liq(o)];
      if (!o.enough) badges.unshift(["grey", "Balance too low"]);
    } else if (o.noRoute) {
      right = `<div class="bal">no swap route</div>`; badges = [["grey", "Can't convert to USDC right now"]];
    } else {
      right = `<div class="bal">${fmtNum(o.ui, 5)} ${esc(o.symbol)}</div>`;
      badges = [o.priceUsd ? ["grey", `Worth ${fmtUsd(o.valueUsd)}: not enough`] : ["grey", "No Coingecko price"]];
    }
    const ok = o.inRaw !== undefined && o.enough;
    return `<button class="tok${selected === o ? " sel" : ""}" data-i="${options.indexOf(o)}" ${ok ? "" : "disabled"}>
      ${img}<div><div class="name">${esc(o.symbol)}</div><div class="badges">${badges.map(([c, t]) => `<span class="b ${c}">${esc(t)}</span>`).join("")}</div></div>
      <div>${right}</div></button>`;
  }).join("") || `<div class="empty">This wallet holds no tokens.</div>`;
  $("tokens").querySelectorAll(".tok").forEach((b) => b.addEventListener("click", () => select(options[+b.dataset.i])));
}

// ---------- detail ----------
async function select(o) {
  selected = o; renderList(); showErr("");
  $("detailEmpty").classList.add("hidden"); $("done").classList.add("hidden"); $("detailBody").classList.remove("hidden");
  renderDetail(o);
  const info = o.direct ? null : await tokenInfo(o.mint); // Coingecko token safety facts
  if (selected === o) renderDetail(o, info);
  clearInterval(refreshTimer);
  if (!o.direct) {
    let t = 20;
    refreshTimer = setInterval(async () => {
      t -= 1; $("timer").textContent = t;
      if (t <= 0) { t = 20; await quote(o); if (selected === o) { renderList(); renderDetail(o, info); } }
    }, 1000);
  }
}

function renderDetail(o, info) {
  const inUi = Number(o.inRaw) / 10 ** o.decimals, maxUi = Number(o.maxRaw) / 10 ** o.decimals;
  $("sum").innerHTML = `
    <dt>${esc(inv.label)} receives</dt><dd>${fmtNum(owed, 8)} USDC (${fmtFiat(inv.amount, inv.fiat)})</dd>
    <dt>You pay</dt><dd>${fmtNum(inUi, 6)} ${esc(o.symbol)}</dd>
    ${o.direct ? "" : o.mode === "exactIn"
      ? `<dt>Shop gets at least</dt><dd>${fmtNum(Number(o.minOut) / 1e6, 8)} USDC</dd>`
      : `<dt>At most</dt><dd>${fmtNum(maxUi, 6)} ${esc(o.symbol)}</dd>`}
    <dt>${esc(o.symbol)} price</dt><dd>${fmtUsd(o.priceUsd || usdcUsd)} on Coingecko</dd>`;
  const checks = [];
  if (o.direct) checks.push(["✅", "Paid in USDC directly", "No swap, no slippage. Goes straight to the shop's wallet."]);
  else {
    const [c] = cost(o);
    checks.push([c === "bad" ? "⛔" : c === "warn" ? "⚠️" : "✅", c ? `This swap costs ${fmtNum(o.costPct, 2)}% more than the market price` : "Fair price",
      `You'd spend ${fmtUsd(o.inUsd)} of ${o.symbol} for ${fmtUsd(owed * usdcUsd)} of USDC. Coingecko market price is the yardstick.`]);
    const [l] = liq(o);
    checks.push([l === "warn" ? "⚠️" : "✅", l === "warn" ? "Thin market" : "Enough liquidity",
      `${fmtUsd(o.liquidityUsd)} in ${o.symbol} pools on Solana (Coingecko onchain data).`]);
    const safety = safetyCheck(info);
    if (safety) checks.push([safety.risky ? "⚠️" : "✅", safety.title, safety.detail]);
  }
  $("checks").innerHTML = checks.map(([ic, b, t]) => `<div class="check"><span class="ic">${ic}</span><div><b>${esc(b)}</b><span class="muted">${esc(t)}</span></div></div>`).join("");
  $("payBtn").textContent = canSign ? `Pay ${fmtNum(inUi, 6)} ${o.symbol}` : "Connect a wallet to pay";
  $("payBtn").disabled = !o.enough;
}

$("payBtn").addEventListener("click", async () => {
  if (!canSign) return $("connect").click();
  const o = selected; showErr(""); $("payBtn").disabled = true; $("payBtn").textContent = "Confirm in your wallet…";
  try {
    let tx;
    if (o.direct) tx = await buildUsdcTransfer({ payer: owner, merchant: inv.merchant, amountRaw: owedRaw, reference: inv.reference });
    else {
      const dest = ata(inv.merchant);
      if (!(await accountExists(dest))) throw new Error(`${inv.label}'s wallet has no USDC account yet, so a swap can't deliver to it. Pay in USDC, or ask the shop to receive any USDC once.`);
      await quote(o);
      tx = txFromBase64(await jupSwapTx(o.quote, owner, dest.toBase58()));
    }
    const sig = await signAndSend(tx);
    $("payBtn").textContent = "Confirming on Solana…";
    await confirm(sig);
    clearInterval(refreshTimer);
    $("detailBody").classList.add("hidden"); $("done").classList.remove("hidden");
    $("doneTitle").textContent = `Paid ${fmtFiat(inv.amount, inv.fiat)} to ${inv.label}`;
    $("doneKv").innerHTML = `<dt>You paid</dt><dd>${fmtNum(Number(o.inRaw) / 10 ** o.decimals, 6)} ${esc(o.symbol)}</dd>
      <dt>${esc(inv.label)} got</dt><dd>${fmtNum(owed, 8)} USDC</dd>
      <dt>Transaction</dt><dd><a href="https://solscan.io/tx/${sig}" target="_blank" rel="noopener">${short(sig)}</a></dd>`;
  } catch (e) {
    showErr(e.message || String(e)); $("payBtn").disabled = false; renderDetail(o);
  }
});

async function confirm(sig) {
  for (let i = 0; i < 60; i++) {
    const r = await rpc("getSignatureStatuses", [[sig]]);
    const s = r.value[0];
    if (s?.err) throw new Error("The transaction failed on Solana. Nothing was charged except the network fee.");
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error("Still not confirmed after 90 s. Check your wallet's activity before trying again.");
}

// ?peek=<address> opens the checkout already previewing that wallet (handy for demos and judges).
const peekParam = new URLSearchParams(location.search).get("peek");
if (peekParam && isAddress(peekParam)) { $("peek").value = peekParam; $("peekBtn").click(); }
