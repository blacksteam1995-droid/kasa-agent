// The actions Kasa shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls Kasa's network, the bridge loads it in a hidden frame on Kasa's origin, which has
// no page. Only the names in the manifest's "actions.agentTools" reach a partner's agents.
//
// It imports only the checkout's rules (js/checkout-core.js), which read public onchain
// data through Kasa's own /api proxies on this origin. It loads no Solana SDK and no
// page script, and nothing here can see the merchant page or an open invoice.
import { quotePaymentOptions, checkToken } from "../js/checkout-core.js";
import { FIAT_CODES } from "../js/fiat.js";

/**
 * Shares Kasa's two public reads with every agent site: "can this wallet pay this bill,
 * and with what?" and "is this token safe and liquid enough to accept?".
 */
class BridgeActions {
  /**
   * Every site on the web. Both reads return only public onchain data for an address the
   * caller supplies (balances, prices, liquidity, quotes, token flags): nothing personal
   * and nothing from one visitor's session on Kasa. The owner approved "*" for them.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.quotePaymentOptionsAction());
    actions.register(BridgeActions.checkTokenAction());
  }

  /**
   * Describe the shared wallet read. Same name and input as the page's own action.
   *
   * :return: The action definition.
   */
  static quotePaymentOptionsAction() {
    return {
      name: "quote_payment_options",
      description: "For a public Solana wallet address and a bill (default UAH), list the tokens in that wallet that can pay it through Kasa's checkout: amount needed, route, fair-price check (Jupiter quote vs Coingecko price), liquidity and safety (mint/freeze authority, honeypot, holders, GT score); and the tokens that cannot pay, with the reason. Uses live public onchain data; takes several seconds. Changes nothing and signs nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["wallet", "amount"],
        properties: {
          wallet: {
            type: "string",
            minLength: 1,
            maxLength: 64,
            description: "The payer's public Solana wallet address.",
          },
          amount: {
            type: "number",
            minimum: 0.000001,
            maximum: 1000000000,
            description: "The bill in the fiat currency, such as 450 for 450 UAH.",
          },
          fiat: {
            type: "string",
            enum: FIAT_CODES,
            default: "uah",
            description: "Fiat currency code of the bill. Default uah (Ukrainian hryvnia).",
          },
        },
      },
      execute: quotePaymentOptions,
    };
  }

  /**
   * Describe the shared token read. Same name and input as the page's own action.
   *
   * :return: The action definition.
   */
  static checkTokenAction() {
    return {
      name: "check_token",
      description: "For one Solana token mint address: Coingecko price, pool liquidity, 24h volume, safety facts (mint/freeze authority, honeypot flag, holders, GT score) and whether Kasa's checkout accepts it, with its warnings. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["mint"],
        properties: {
          mint: {
            type: "string",
            minLength: 1,
            maxLength: 64,
            description: "The token's mint address.",
          },
        },
      },
      execute: checkToken,
    };
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;
