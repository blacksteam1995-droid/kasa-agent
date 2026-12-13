// A stand-in for "@solana/web3.js", which the page loads from esm.sh through its import
// map. The tests map the bare specifier here (see kasa_mocks.mjs), so merchant.js and
// sol.js can be imported under Node with no network. It does only what the merchant page
// needs at load time and when it creates an invoice: address checks, a new reference key
// and the shop's USDC account address. It builds no transactions.

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Base58-decode to a byte count, as bs58 + BN do in web3.js PublicKey. */
function decodedBytes(text) {
  let n = 0n;
  for (const c of text) {
    const i = B58.indexOf(c);
    if (i < 0) throw new Error("Invalid public key input");
    n = n * 58n + BigInt(i);
  }
  let bytes = 0;
  while (n > 0n) { n >>= 8n; bytes += 1; }
  return bytes;
}

export class PublicKey {
  constructor(value, trusted = false) {
    const text = value instanceof PublicKey ? value.value : String(value);
    if (!trusted && decodedBytes(text) > 32) throw new Error("Invalid public key input");
    this.value = text;
  }
  toBase58() { return this.value; }
  toString() { return this.value; }
  toBuffer() { return Buffer.from(this.value); }
  /** The tests only need a stable address per owner: "ata-" plus the owner's start. */
  static findProgramAddressSync(seeds) {
    return [new PublicKey(`ata-${seeds[0].toString().slice(0, 20)}`, true), 255];
  }
}

let counter = 0;
export class Keypair {
  static generate() {
    counter += 1;
    // A valid-looking base58 key that changes on every call.
    return { publicKey: new PublicKey(`Ref${String(counter).padStart(6, "1")}`.replace(/0/g, "1") + "1".repeat(32), true) };
  }
}

export class TransactionInstruction { constructor(opts) { Object.assign(this, opts); } }
export class TransactionMessage { constructor(opts) { Object.assign(this, opts); } compileToV0Message() { return this; } }
export class VersionedTransaction { constructor(msg) { this.message = msg; } static deserialize() { return new VersionedTransaction(null); } }
export const SystemProgram = { programId: new PublicKey("11111111111111111111111111111111") };
