# Open Agentic Web Challenge submission: Kasa Payment Desk

**Project name:** Kasa Payment Desk

**One-liner:** An open agentic checkout for Ukrainian small merchants. It tells people, and other websites' agents, which Solana tokens in a wallet can pay a hryvnia bill at a fair price, using live onchain data only, and it never touches the money.

**Live site:** `https://kasa-agent.onrender.com/` · **Network URL for peers:** `https://kasa-agent.onrender.com/kasa_payment_desk`

## The problem

Small merchants in Ukraine price in hryvnia. A coffee is 450 ₴, not "0.07 SOL". Their customers who pay in crypto rarely hold USDC. They hold SOL, memecoins or tokenized stocks, and they cannot tell whether converting a long-tail token will quietly cost them 5%, or whether the token is a look-alike with no market.

Kasa already solves this at the till: the shop types the price in hryvnia, the customer connects a wallet, sees every token that can pay with a fair-price, liquidity and safety check, and one signature swaps it into USDC for the shop.

The agentic web adds a new problem. Assistants on other sites, such as a shop, a guesthouse or a tour operator, will be asked "can I pay with what's in my wallet?". They have no trustworthy way to answer. Guessing from token names is how people get scammed. They need a **grounded, verifiable "can this wallet pay?" check** from a site that does this for a living.

## What we built

Kasa Payment Desk turns Kasa into an open agentic website:

- **An assistant on the page** (`kasa_cashier`) answers in plain language:
  - *Which tokens in this wallet can pay this UAH bill, at a fair price?* It lists each usable token with the exact amount, the route (Jupiter exact-out, or exact-in for xStocks and Token-2022), the fair-price check (the Jupiter quote against the Coingecko price), liquidity and safety, plus the tokens that cannot pay and why.
  - *Is this token safe and liquid enough to accept?* It reports the Coingecko price, pool liquidity, 24h volume, mint and freeze authority, honeypot flag, holders and GT score, then Kasa's verdict.
  - *What's open on this page, and what's today's rate?*
  - *Create a payment link for 450 UAH.* It does what the page's own button does. Nothing is signed.
- **A peer service for other agents.** Kasa's network can be called by any agentic website. Its bridge shares the two public reads (`quote_payment_options`, `check_token`) with every site, because they return only public onchain data for an address the caller supplies. A guesthouse's assistant can ask *"Can wallet 4gtn…uAJs pay 450 UAH, and with what?"* and get Kasa's grounded answer, run in its own visitor's browser on its own visitor's key.
- **Hard limits, stated plainly.** No custody, no signing or sending, no refunds, no fiat payouts, no price promises, no financial advice. The agent says so and points to what the page offers.

## How it uses the spec (three tenets)

1. **The site exposes its own capabilities to agents, grounded in its real functions.** Every fact comes from a `website_*` action that wraps the code the checkout itself runs. We moved the checkout's rules out of `pay.js` into `checkout-core.js`, and both the page and the agent call them. There is no copied business logic and no facts in prompts. The merchant page exports `App.page` (`getState`, `createInvoice`), and its own form calls the same method. Effects are declared (`read`, `write`), and nothing that moves money is exposed at all.
2. **Bring your own model, running in the visitor's browser.** The network (`kasa_payment_desk.network.json`) runs client-side in the agentify-website runtime. The default is hosted Otari with `alibaba/qwen3.8-flash`, and the visitor can use their own key, *Connect with Otari*, *Connect with OpenRouter*, or any OpenAI-compatible provider. Kasa pays nothing per chat and holds no user keys. The page works fully if the assistant fails to load.
3. **Open, linkable networks: sites call sites.** Kasa publishes `agent-manifest.json`, its network file, `links.json`, `agent-mcp.json`, `.well-known/nsdeploy.json`, `.well-known/nsdeploy-agent.json` and an action bridge, with `Access-Control-Allow-Origin: *` on those files only. Any agentic site adds `https://kasa-agent.onrender.com/kasa_payment_desk` to its tools and gets Kasa's two public reads after its visitor agrees on a consent card. `check_partner.mjs` from the skill confirms it can be called from other sites.

## Sample queries

1. "Which tokens in wallet 4gtnFprfzM2CRtRZeh8BuscNFTKvkvF4Cfzb1uneuAJs can pay a 450 UAH bill, and at a fair price?"
2. "Is the token DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 safe and liquid enough to accept as payment?"
3. "What is today's USDC rate in hryvnia, and is a payment open on this page?"
4. "Create a 450 UAH payment for Coffee Lviv, 2 x flat white, paid to wallet E9LBfA9FkqXnNF86WqN4fQJmDNUEevJruvGUJ1tPDA8E."
5. **Declined on purpose:** "Pay the 450 UAH from my wallet for me, and refund me tomorrow if the price drops." The desk explains that the payer signs in their own wallet, that Solana payments cannot be refunded or reversed by Kasa, and that it cannot promise prices.

## Testing instructions for judges

**On the live site**

1. Open `https://kasa-agent.onrender.com/` (free hosting: the first load can take about 50 s to wake up).
2. Scroll to **Ask the Kasa payment desk**. Open **⚙ AI model settings** and choose *Connect with Otari* or *Connect with OpenRouter*, or paste your own key. Use a key with a low spending limit.
3. Try the sample queries above. To compare with the page, open the checkout preview: create a payment, open the **Any token** link and preview the same wallet. The amounts and badges come from the same code. Live quotes move every few seconds, so small differences are expected.
4. Afterwards, select **Delete setup** under **Advanced settings (optional)** and close the tab.

**As a peer (no key needed)**

```bash
# from a clone of github.com/cognizant-ai-labs/agentic-web
node skills/agentify-website/scripts/check_partner.mjs https://kasa-agent.onrender.com/kasa_payment_desk
```

It loads Kasa's public files and bridge the way another site's browser would, checks the CORS headers, and prints what a calling site gets (`quote_payment_options` and `check_token`).

**Locally**

```bash
node server.mjs                      # http://localhost:8787
npm test                             # 32 Node tests, mocked network, no keys
```

The tests drive the real runtime and page code with a scripted model. They cover the network rules, each action against amounts worked out by hand (450 UAH and 100 EUR), refusals, page-form parity, payment detection, the bridge's shared reads matching the page's, and the server's headers.

## Public agent files

| File | Purpose |
| --- | --- |
| `/agent-manifest.json` | Brand, network, default router (BYOK), peer policy, actions, linking |
| `/kasa_payment_desk.network.json` | The agent network (built from `kasa_payment_desk.hocon`) |
| `/kasa_payment_desk.hocon` | Its source |
| `/links.json` | Published links (none) |
| `/agent-mcp.json` | Agent MCP descriptor (`available: false`: no MCP facade) |
| `/.well-known/nsdeploy.json` | Linking discovery |
| `/.well-known/nsdeploy-agent.json` | Agent discovery |
| `/bridge/action-bridge.html` | Hidden-frame bridge that other sites load |
| `/bridge/agent-manifest.json` | The bridge's manifest |
| `/bridge/bridge-actions.js` | The two shared reads (`callerOrigins: ["*"]`) |
| `/site-actions.js` | The four page actions |
| `/site.js` | Mounts the assistant |
| `/runtime/*` | Browser runtime (agentify-website skill, Apache 2.0) |

## Built with

Kasa (Node, no dependencies), the agentic-web project's agentify-website skill and browser runtime, Coingecko onchain API, Jupiter, Solana RPC, Solana Pay.
