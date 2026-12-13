# Submission kit (not part of the app)

## Superteam form

**Project name:** Kasa

**One-liner:** Price in your own currency, get paid in any Solana token: a checkout that uses Coingecko data to price the invoice and to tell the customer whether paying with their token is a fair deal.

**Description:**
Small shops and freelancers think in hryvnia, euro or złoty; their customers hold SOL, memecoins or tokenized stocks. Kasa lets the merchant type a price in any of 15 fiat currencies and share a link or QR. The customer connects a wallet and sees every token they can pay with, ranked by what the conversion really costs. Each option carries plain-language checks built on Coingecko data: fair price (Jupiter quote vs Coingecko market price), liquidity (onchain pool reserves) and token safety (mint/freeze authority, honeypot flag, holders, GT score). One signature swaps into USDC and delivers it straight to the merchant's wallet; the merchant screen flips to Paid when it lands. Direct USDC and Solana Pay QR are supported too. No custody, no database, no account.

**Coingecko endpoints:** /simple/price (fiat rate), /onchain/networks/solana/tokens/multi (prices, liquidity, logos), /onchain/networks/solana/tokens/{address}/info (safety facts).

**Solana:** wallet connect, Jupiter swap with destinationTokenAccount (exact-out, with an exact-in fallback for xStocks / Token-2022), TransferChecked + Solana Pay reference, payment detection on the merchant's USDC account. All three transaction types simulated on mainnet.

**Links:** GitHub: https://github.com/blacksteam1995-droid/kasa · Demo video: <video URL> · Live: https://kasa-m7xd.onrender.com

## Demo video (under 3 minutes)

| Time | Screen | Say |
|---|---|---|
| 0:00–0:20 | Merchant page | "A coffee shop in Lviv prices in hryvnia. Their customers hold SOL, memecoins, even tokenized Tesla. Kasa connects the two." |
| 0:20–0:45 | Type 450 UAH, wallet, shop name, Create payment | "The shop types the price in its own currency. Coingecko gives the live USDC rate. Two QR codes: any token, or plain USDC via Solana Pay." |
| 0:45–1:30 | Open the Any token link, preview wallet 4gtn… | "The customer sees every token they could pay with, ranked by what conversion really costs. SOL, USDC, and xStocks: Tesla, Nvidia, Google." |
| 1:30–2:15 | Click TSLAx, then a memecoin in wallet 6QJz… | "Each option is checked with Coingecko data: is the price fair versus the market, is there liquidity, does the token have open admin powers. Tesla has mint authority, so we warn." |
| 2:15–2:45 | Code / README section | "One signature swaps into USDC and delivers it straight to the shop's wallet. No custody, no database. The shop's screen flips to Paid when the USDC lands." |
| 2:45–3:00 | Merchant page | "Kasa: price in your currency, get paid in any token. Built on the Coingecko API and Solana." |
