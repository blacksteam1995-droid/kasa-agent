// Registers Kasa's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Every action wraps a function the page already uses: the merchant page object in
// js/merchant.js (imported by the same URL index.html loads it from) and the checkout's
// rules in js/checkout-core.js, which pay.js uses too. No business rule is copied here.
// No action signs or sends a transaction: payment stays in the customer's own wallet.
import { App } from "./js/merchant.js";
import { FIAT_CODES } from "./js/fiat.js";
import { quotePaymentOptions, checkToken } from "./js/checkout-core.js";

/**
 * Describes Kasa's operations as actions the agents can call.
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.checkoutStateAction());
    actions.register(SiteActions.quotePaymentOptionsAction());
    actions.register(SiteActions.checkTokenAction());
    actions.register(SiteActions.createInvoiceAction());
  }

  /**
   * The amount and currency arguments, shared by the read and the write.
   *
   * :return: Schema properties.
   */
  static amountProperties() {
    return {
      amount: {
        type: "number",
        minimum: 0.000001,
        maximum: 1000000000,
        description: "The bill in the fiat currency, such as 450 for 450 UAH, from the visitor or website_get_checkout_state.",
      },
      fiat: {
        type: "string",
        enum: FIAT_CODES,
        default: "uah",
        description: "Fiat currency code of the bill. Default uah (Ukrainian hryvnia).",
      },
    };
  }

  /**
   * Describe the read of the merchant page's state.
   *
   * :return: The action definition.
   */
  static checkoutStateAction() {
    return {
      name: "get_checkout_state",
      description: "Read this Kasa page: the open invoice (amount, currency, shop name, note, the shop's wallet, USDC owed, customer payment link, paid or waiting), the merchant form's draft, the live Coingecko USDC rate in the invoice's or form's currency, and the supported currencies. Changes nothing. Call it before answering about the current bill or rate, and again in each turn that needs it: the visitor can also use the page.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: SiteActions.readState,
    };
  }

  /**
   * Return a fresh copy of the page state.
   *
   * :return: A promise of the page state as plain JSON data.
   */
  static readState() {
    return App.page.getState();
  }

  /**
   * Describe the read that finds which tokens in a wallet can pay a bill.
   *
   * :return: The action definition.
   */
  static quotePaymentOptionsAction() {
    return {
      name: "quote_payment_options",
      description: "For a public Solana wallet address and a bill (default UAH), list the tokens in that wallet that can pay it through Kasa's checkout: amount needed, route, fair-price check (Jupiter quote vs Coingecko price), liquidity and safety (mint/freeze authority, honeypot, holders, GT score); and the tokens that cannot pay, with the reason. Uses live public onchain data (Solana RPC, Coingecko, Jupiter); takes several seconds. Changes nothing and signs nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["wallet", "amount"],
        properties: {
          wallet: {
            type: "string",
            minLength: 1,
            maxLength: 64,
            description: "The payer's public Solana wallet address, as the visitor gave it.",
          },
          ...SiteActions.amountProperties(),
        },
      },
      execute: quotePaymentOptions,
    };
  }

  /**
   * Describe the read that checks one token.
   *
   * :return: The action definition.
   */
  static checkTokenAction() {
    return {
      name: "check_token",
      description: "For one Solana token mint address: Coingecko price, pool liquidity, 24h volume, safety facts (mint/freeze authority, honeypot flag, holders, GT score) and whether Kasa's checkout accepts it, with its warnings. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["mint"],
        properties: {
          mint: {
            type: "string",
            minLength: 1,
            maxLength: 64,
            description: "The token's mint address, from the visitor or from website_quote_payment_options.",
          },
        },
      },
      execute: checkToken,
    };
  }

  /**
   * Describe the write that creates a payment on the merchant page.
   *
   * :return: The action definition.
   */
  static createInvoiceAction() {
    return {
      name: "create_invoice",
      description: "Call it only when the visitor asks to create a payment request. Does what the page's Create payment button does: shows the QR codes and the customer payment link on this page and watches the shop's wallet for the USDC. Signs and sends nothing; the visitor can close it with New payment. Refuses while another invoice is open unless replaceCurrent is true, which the visitor must ask for. Returns the invoice with its link, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["amount", "merchant"],
        properties: {
          ...SiteActions.amountProperties(),
          merchant: {
            type: "string",
            minLength: 1,
            maxLength: 64,
            description: "The shop's Solana wallet address where USDC arrives, from the visitor or the form in website_get_checkout_state.",
          },
          label: {
            type: "string",
            maxLength: 60,
            description: "Shop name shown to the customer (the page allows 40 characters). Optional.",
          },
          memo: {
            type: "string",
            maxLength: 80,
            description: "What the payment is for (the page allows 60 characters). Optional.",
          },
          replaceCurrent: {
            type: "boolean",
            description: "True only when the visitor asked to replace the invoice already open.",
          },
        },
      },
      execute: SiteActions.createInvoice,
    };
  }

  /**
   * Create the invoice through the page's own operation.
   *
   * :param args: The validated arguments.
   * :return: A promise of the invoice, or {ok: false, reason} when the page refuses.
   */
  static createInvoice(args) {
    return App.page.createInvoice(args);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;
