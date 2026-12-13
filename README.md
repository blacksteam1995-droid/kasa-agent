# Kasa Payment Desk: an open agentic checkout for Solana

**Open Agentic Web Challenge** · built on [Kasa](https://kasa-m7xd.onrender.com), a Long Tail hackathon checkout

A small shop in Lviv prices a coffee at 450 ₴. The customer holds SOL, BONK, or a Tesla token, but no hryvnia and no USDC. Kasa (Ukrainian for "till") closes that gap:

- **The shop** types the price in its own currency and gets two QR codes.
- **The customer** opens the checkout, connects a wallet and sees every token they could pay with. For each one, Kasa shows the exact amount and a plain-language check: is this a fair price, is there enough liquidity, does the token have open admin powers?
- **One signature** swaps the customer's token into USDC and sends it straight to the shop's wallet. The shop's screen flips to **Paid** when the USDC lands.

This copy turns Kasa into an **open agentic website** (per the [Worldwide Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md)):

- **The Kasa payment desk** is an assistant on the home page. Ask it *"Which tokens in wallet X can pay a 450 UAH bill, and at a fair price?"*, *"Is this token safe and liquid enough to accept?"*, or *"Create a 450 UAH payment for Coffee Lviv"*. It answers only from Kasa's own live data (Solana RPC balances, Coingecko onchain prices, liquidity and safety flags, Jupiter quotes), through the same functions the checkout uses.
- **Other agentic websites can call it as a peer.** A shop's or a guesthouse's assistant can ask Kasa's network "can wallet X pay 450 UAH, and with what?" and get a grounded answer, run in its own visitor's browser.
- **It never signs or sends anything.** Payment stays with the payer, in their own wallet, on Kasa's payment link.

## The assistant

| | |
| --- | --- |
| Network | `kasa_payment_desk` (one agent, `kasa_cashier`) |
| Network URL | `https://kasa-agent.onrender.com/kasa_payment_desk` (the folder that holds `agent-manifest.json`, then the network name) |
| Default model | `alibaba/qwen3.8-flash` on hosted Otari, with your own key (BYOK). **⚙ AI model settings** also offers *Connect with Otari*, *Connect with OpenRouter*, or any OpenAI-compatible provider. |
| Data it reads | Only Kasa's actions below. No facts are written into its instructions. |

### Actions

| Action | Effect | What it does | Wraps |
| --- | --- | --- | --- |
| `get_checkout_state` | read | The open invoice (amount, currency, shop, note, shop wallet, USDC owed, customer link, paid or waiting), the form's draft, the live USDC rate, supported currencies | `App.page.getState()` in `public/js/merchant.js` |
| `quote_payment_options` | read | For a wallet address and a bill (default UAH): the tokens that can pay it, with amount, route, fair-price check, liquidity and safety; and the tokens that cannot, with the reason | `quotePaymentOptions()` in `public/js/checkout-core.js` (the checkout's own `loadPaymentOptions`, `quoteOption`, `liq`, `cost`, `rank`, `safetyCheck`, which `pay.js` uses too) |
| `check_token` | read | For a mint address: Coingecko price, liquidity, 24h volume, mint/freeze authority, honeypot flag, holders, GT score, and Kasa's verdict | `checkToken()` in `public/js/checkout-core.js` |
| `create_invoice` | write (undoable with **New payment**) | What the **Create payment** button does: QR codes, customer link, payment watcher. Refuses while another invoice is open unless the visitor asks to replace it | `App.page.createInvoice()` in `public/js/merchant.js` |

There is no `irreversible` action: nothing in Kasa can move money without the payer's wallet. `read` and `write` actions run without a dialog.

**What it declines:** signing, sending or approving a payment; holding funds; refunds or reversals; paying out hryvnia or any fiat; promising or locking a price; financial or investment advice; accounts or order history.

### How other agent sites call Kasa

1. Put Kasa's network URL in the calling agent's `tools`, e.g. `"https://kasa-agent.onrender.com/kasa_payment_desk"`, add `"https://kasa-agent.onrender.com"` to `allowed_peers` in your `agent-manifest.json`, and a `link_labels` entry such as `"Kasa Payment Desk"`.
2. Your visitor sees a consent card, then your runtime loads Kasa's `agent-manifest.json`, `kasa_payment_desk.network.json`, `links.json` and the hidden-frame bridge `bridge/action-bridge.html`, and runs `kasa_cashier` in your visitor's browser, on your visitor's key and model.
3. Kasa's bridge (`public/bridge/bridge-actions.js`) shares exactly two reads, with every site (`callerOrigins: ["*"]`): **`quote_payment_options`** and **`check_token`**. They return public onchain data for an address the caller supplies, nothing personal and nothing from a Kasa visitor's session. They run in a hidden frame on Kasa's origin, through Kasa's own `/api` proxies. Calling sites get no write and no page state, so their assistant points to Kasa for creating a payment.
4. A good request: *"Can wallet 4gtn…uAJs pay 450 UAH, and with which tokens?"* (under 140 characters, no names, emails or phone numbers).

Check it from the command line with the agentic-web repository's skill script:

```bash
node skills/agentify-website/scripts/check_partner.mjs https://kasa-agent.onrender.com/kasa_payment_desk
```

### Privacy and keys

The assistant sends your messages, and the page data it reads (the open invoice, the form, and any wallet or token address you give), to the LLM provider you choose. Your key stays in your browser for this site. No key or token is in any file here. If you try a key on `localhost`, the runtime also keeps it in a cookie that any local site can read: use a key with a low spending limit, then select **Delete setup** under **Advanced settings (optional)** and close the tab.

## Why it's useful

Crypto payments break down at the till for two reasons:

- **Merchants think in local money.** They don't want to quote "0.1753 SOL" or carry the price risk.
- **Customers don't hold the right token,** and can't tell whether converting a long-tail token will quietly cost them 5%.

Kasa uses Coingecko market data for both: it prices the invoice and judges the swap. It works for 15 fiat currencies and any token on Solana with a market, from SOL to memecoins to tokenized stocks (xStocks).

## How Coingecko data drives the product

| On screen | Coingecko API endpoint |
|---|---|
| Invoice in ₴ / € / zł… converted to USDC | `/simple/price?ids=usd-coin&vs_currencies=<fiat>` |
| Every token in the wallet: price, logo, liquidity | `/onchain/networks/solana/tokens/multi/{addresses}` (`price_usd`, `total_reserve_in_usd`, `image_url`) |
| **Fair price** check: what the swap costs vs the market | Jupiter's quote compared with Coingecko `price_usd` for the same token |
| **Liquidity** badge (deep, OK, thin) | `total_reserve_in_usd` from the same call |
| **Safety** check: mint and freeze authority, honeypot flag, holders, GT score | `/onchain/networks/solana/tokens/{address}/info` |

The checkout is ranked by usability. First come tokens you can actually pay with, cheapest conversion first; then tokens with too little balance; then tokens with no route. Tokens with no Coingecko price are shown but can't be used, which also catches look-alike tokens: a fake "USDC" with no market shows up as *No Coingecko price*.

## How Solana is used

- **Wallet connect** (Phantom, Solflare, Backpack) reads the payer's SOL, SPL and Token-2022 balances over RPC.
- **Swap and pay in one transaction.** A Jupiter swap delivers USDC straight to the merchant's associated token account (`destinationTokenAccount`).
  - Exact-out routing is used where it exists, so the shop gets exactly the invoice.
  - For markets without an exact-out route (tokenized stocks, many Token-2022 assets), Kasa falls back to exact-in. It sizes the input from Coingecko's price until the *guaranteed minimum* output covers the invoice.
- **Direct USDC** payments are built in the browser: `CreateIdempotent` for the merchant's USDC account plus `TransferChecked`, with a Solana Pay reference key attached.
- **Solana Pay QR** (transfer request): customers with a phone wallet can pay USDC without opening the web checkout.
- **Payment detection:** the merchant screen watches its USDC account (`getSignaturesForAddress` + `getTransaction`) and marks the invoice paid once the USDC delta covers the invoice. This works for all three payment paths.

All three transaction types (USDC transfer, exact-out swap, exact-in tokenized-stock swap) were simulated against mainnet with `simulateTransaction` and succeed.

## Run it

You need Node 18 or newer for the server and Node 22.15 or newer for the tests. There is nothing to install.

```bash
cd kasa_agentified
cp .env.example .env        # optional: add COINGECKO_API_KEY (and SOLANA_RPC_URL)
node server.mjs             # http://localhost:8787  (PORT=8090 node server.mjs for another port)
npm test                    # node --test "tests/*.test.mjs": no network, no keys
```

**Without a key**, Coingecko requests go through the public Long Tail Builder Kit proxy, so a judge can try the app immediately. With `COINGECKO_API_KEY` set, the server calls `pro-api.coingecko.com` directly.

**Try it without spending anything:**

1. Open http://localhost:8787, enter `450` UAH and any Solana address as the shop wallet (for example `E9LBfA9FkqXnNF86WqN4fQJmDNUEevJruvGUJ1tPDA8E`), then press **Create payment**.
2. Open the **Any token** link. Under *Just looking?*, preview the checkout with a public wallet (or add `?peek=<address>` before the `#` in the link):
   - `4gtnFprfzM2CRtRZeh8BuscNFTKvkvF4Cfzb1uneuAJs`: SOL, USDC and Tesla, Nvidia, Google and Strategy xStocks.
   - `6QJzieMYfp7yr3EdrePaQoG3Ghxs2wM98xSLRu8Xh56U`: SOL, WIF, BOME, RENDER and long-tail memecoins.
3. On the home page, scroll to **Ask the Kasa payment desk**, add your key in **⚙ AI model settings**, and ask the same question in words.

### Deploy (Render)

`server.mjs` is a plain Node server with no dependencies:

1. New **Web Service** from this repo. Runtime: Node.
2. Build command: none (leave empty, or `npm install`, which installs nothing). Start command: `node server.mjs`.
3. Environment variable (optional but recommended): `COINGECKO_API_KEY`. Optional: `SOLANA_RPC_URL`. Render's `RENDER` and `PORT` variables are picked up automatically.

The server sends `Access-Control-Allow-Origin: *` on the assistant's public files only (`agent-manifest.json`, `*.network.json`, `*.hocon`, `links.json`, `agent-mcp.json`, `.well-known/*`, `bridge/*`, `runtime/*`, `site.js`, `site-actions.js`), never on `/api/*`. It sends the sandbox worker's Content-Security-Policy on `runtime/sandbox-worker.js`, and nothing that blocks framing, so other sites can load `bridge/action-bridge.html` in a hidden frame.

### Rebuilding the network

`public/kasa_payment_desk.hocon` is the source of truth. After changing it or `public/agent-manifest.json`, rebuild with the agentic-web repository's skill (paths from that repository's root):

```bash
node skills/agentify-website/scripts/build_network.mjs <this folder>/public/kasa_payment_desk.hocon --manifest <this folder>/public/agent-manifest.json
```

This writes `kasa_payment_desk.network.json`, `agent-mcp.json`, `.well-known/nsdeploy*.json` and `bridge/action-bridge.html` + `bridge/agent-manifest.json`. Do not edit those by hand, and do not edit `public/runtime/`.

## Security notes

- **The API key stays on the server.** The browser only calls `/api/cg/*`, `/api/jup/*` and `/api/rpc`.
- **The proxies use allowlists:** 5 Coingecko paths, 2 Jupiter routes, and 7 read-only RPC methods. They do not send CORS headers, so other sites cannot use them directly; the bridge reads them from Kasa's own origin.
- **No key is committed.** `.env` is git-ignored.
- **Kasa never signs anything.** The wallet shows the full transaction, and the user approves or rejects it. The assistant has no action that signs or sends.
- **Not financial advice.** The badges are computed by Kasa from Coingecko data. They are not Coingecko fields or ratings.

## Limits

- The assistant runs in the visitor's browser on their own key; live answers depend on the visitor's model following the tool rules.
- `write` actions (`create_invoice`) run without a dialog; it only shows a payment request on the page and can be closed with **New payment**.
- Quotes move every few seconds; the checkout re-quotes before payment. A wallet check makes several Coingecko and Jupiter calls and takes a few seconds; free-tier rate limits can slow it.
- Calling sites get only the two shared reads; creating an invoice happens on Kasa's own page.
- The network file, including the instructions, is public.

## Project layout

```
server.mjs                     static server + Coingecko / Jupiter / RPC proxies + agent-file headers
public/index.html              merchant page + the payment desk assistant section
public/pay.html                customer checkout
public/js/api.js               Coingecko, Jupiter and RPC clients
public/js/sol.js               wallet connect, ATA derivation, USDC transfer builder, Solana Pay URL
public/js/fiat.js              currencies and formatting (no Solana SDK)
public/js/invoice.js           invoice encoding (in the URL, no database), payment watcher
public/js/checkout-core.js     the checkout's rules: options, quotes, fair price, liquidity, safety (shared by pay.js, the assistant and the bridge)
public/js/merchant.js          merchant page; exports App.page (getState, createInvoice, clear)
public/js/pay.js               checkout page logic
public/site.js                 boots the assistant (the page works without it)
public/site-actions.js         the four website_* actions
public/kasa_payment_desk.hocon source of the agent network
public/kasa_payment_desk.network.json   built network (generated)
public/agent-manifest.json     brand, router, actions, linking
public/links.json, public/agent-mcp.json, public/.well-known/nsdeploy*.json   discovery files (generated)
public/bridge/                 action-bridge.html + agent-manifest.json (generated), bridge-actions.js (the two shared reads)
public/runtime/                browser runtime, copied unchanged from the agentify-website skill
tests/                         Node tests: network, actions, bridge, page, server headers (mocked network)
```

Data by [Coingecko API](https://www.coingecko.com/en/api). Swaps by Jupiter. Agent runtime from the agentic-web project's agentify-website skill (Apache 2.0, see `public/runtime/LICENSE.txt`). MIT license.
