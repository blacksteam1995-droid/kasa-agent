// Solana helpers: addresses, wallet connection, transaction building.
import {
  PublicKey, Keypair, TransactionInstruction, TransactionMessage, VersionedTransaction, SystemProgram,
} from "@solana/web3.js";
import { USDC, rpc } from "./api.js";

export const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
export const USDC_PK = new PublicKey(USDC);
export const USDC_DECIMALS = 6;

export function isAddress(s) {
  try { new PublicKey(s); return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s); } catch { return false; }
}

export function ata(owner, mint = USDC_PK) {
  return PublicKey.findProgramAddressSync([new PublicKey(owner).toBuffer(), TOKEN_PROGRAM.toBuffer(), mint.toBuffer()], ATA_PROGRAM)[0];
}

export const newReference = () => Keypair.generate().publicKey.toBase58();

// ---------- wallet (Phantom, Solflare, Backpack: anything that injects window.solana-style provider) ----------
export function provider() {
  return window.phantom?.solana || window.solflare || window.backpack || window.solana || null;
}

export async function connectWallet() {
  const p = provider();
  if (!p) throw new Error("No Solana wallet found in this browser. Install Phantom or Solflare, or pay with the QR code.");
  const r = await p.connect();
  return (r?.publicKey || p.publicKey).toBase58();
}

// ---------- transactions ----------
function u64le(n) {
  const b = new Uint8Array(8); let x = BigInt(n);
  for (let i = 0; i < 8; i++) { b[i] = Number(x & 0xffn); x >>= 8n; }
  return b;
}

/** Direct USDC payment: create the merchant's USDC account if needed, then transferChecked. Reference key attached for tracking. */
export async function buildUsdcTransfer({ payer, merchant, amountRaw, reference }) {
  const payerPk = new PublicKey(payer), merchantPk = new PublicKey(merchant);
  const src = ata(payerPk), dst = ata(merchantPk);
  const createAta = new TransactionInstruction({
    programId: ATA_PROGRAM,
    keys: [
      { pubkey: payerPk, isSigner: true, isWritable: true },
      { pubkey: dst, isSigner: false, isWritable: true },
      { pubkey: merchantPk, isSigner: false, isWritable: false },
      { pubkey: USDC_PK, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: new Uint8Array([1]), // CreateIdempotent
  });
  const transfer = new TransactionInstruction({
    programId: TOKEN_PROGRAM,
    keys: [
      { pubkey: src, isSigner: false, isWritable: true },
      { pubkey: USDC_PK, isSigner: false, isWritable: false },
      { pubkey: dst, isSigner: false, isWritable: true },
      { pubkey: payerPk, isSigner: true, isWritable: false },
      { pubkey: new PublicKey(reference), isSigner: false, isWritable: false },
    ],
    data: new Uint8Array([12, ...u64le(amountRaw), USDC_DECIMALS]), // TransferChecked
  });
  const { value } = await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const msg = new TransactionMessage({ payerKey: payerPk, recentBlockhash: value.blockhash, instructions: [createAta, transfer] }).compileToV0Message();
  return new VersionedTransaction(msg);
}

export function txFromBase64(b64) {
  return VersionedTransaction.deserialize(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
}

export async function signAndSend(tx) {
  const p = provider();
  const r = await p.signAndSendTransaction(tx);
  return r.signature || r;
}

export async function accountExists(addr) {
  const r = await rpc("getAccountInfo", [addr.toString(), { encoding: "base64" }]);
  return !!r.value;
}

/** Solana Pay transfer-request URL: any Solana Pay wallet can scan it. */
export function solanaPayUrl({ merchant, usdc, reference, label, message }) {
  const q = new URLSearchParams({ amount: usdc, "spl-token": USDC, reference, label, message });
  return `solana:${merchant}?${q.toString().replace(/\+/g, "%20")}`;
}
