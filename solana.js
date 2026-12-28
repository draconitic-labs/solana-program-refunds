"use strict";
// Shared by the lookup pages: addresses, balances, transactions and browser wallets. No libraries.

const SYSTEM = "11111111111111111111111111111111";
const FEE_TO = "2RWKLr4NqDFZ6cBNKKnyvjMvj3dCiWkg4XCNjD1ZJBDG";
const FEE_PERCENT = 5;
const RPC = "https://solana-rpc.publicnode.com";
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

const $ = (id) => document.getElementById(id);
const sol = (lamports, digits = 2) => (lamports / 1e9).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const total = (list) => list.reduce((n, b) => n + b[1], 0);
const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

function decode58(text) {
  let n = 0n;
  for (const c of text) {
    const i = ALPHABET.indexOf(c);
    if (i < 0) throw new Error("That is not a Solana address.");
    n = n * 58n + BigInt(i);
  }
  const out = [];
  for (; n > 0n; n >>= 8n) out.unshift(Number(n & 255n));
  for (let i = 0; i < text.length && text[i] === "1"; i++) out.unshift(0);
  return Uint8Array.from(out);
}

function encode58(bytes) {
  let n = bytes.reduce((a, b) => a * 256n + BigInt(b), 0n), s = "";
  for (; n > 0n; n /= 58n) s = ALPHABET[Number(n % 58n)] + s;
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) s = "1" + s;
  return s;
}

async function rpc(method, params) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const d = await r.json();
  if (d.error) throw new Error(d.error.message);
  return d.result;
}

// The first `length` bytes and the balance of each account, or null where it no longer exists.
async function accounts(addresses, length) {
  const out = [];
  for (const part of chunks(addresses, 10)) { // the public endpoint answers for ten accounts at a time
    const { value } = await rpc("getMultipleAccounts", [part, { encoding: "base64", dataSlice: { offset: 0, length } }]);
    out.push(...value.map((a, i) => a && { address: part[i], owner: a.owner, lamports: a.lamports, data: Uint8Array.from(atob(a.data[0]), (c) => c.charCodeAt(0)) }));
  }
  return out;
}

const feeTransfer = (payer, lamports) => {
  const data = new DataView(new ArrayBuffer(12));
  data.setUint32(0, 2, true); // Transfer
  data.setBigUint64(4, BigInt(lamports), true);
  return { program: SYSTEM, keys: [[payer, 1], [FEE_TO, 1]], data: [...new Uint8Array(data.buffer)] };
};

// An unsigned legacy transaction with one signer. Each key is [address, writable].
function transaction(signer, instructions, blockhash) {
  const writable = new Set(), readonly = new Set();
  for (const ix of instructions) {
    ix.keys.forEach(([k, w]) => (w ? writable : readonly).add(k));
    readonly.add(ix.program);
  }
  writable.delete(signer); readonly.delete(signer);
  writable.forEach((k) => readonly.delete(k));
  const keys = [signer, ...writable, ...readonly], at = new Map(keys.map((k, i) => [k, i]));
  const message = [1, 0, readonly.size, keys.length, ...keys.flatMap((k) => [...decode58(k)]), ...decode58(blockhash), instructions.length,
    ...instructions.flatMap((ix) => [at.get(ix.program), ix.keys.length, ...ix.keys.map(([k]) => at.get(k)), ix.data.length, ...ix.data])];
  return Uint8Array.from([1, ...new Uint8Array(64), ...message]);
}

const wallets = new Set();
const register = (...found) => { found.forEach((w) => wallets.add(w)); return () => found.forEach((w) => wallets.delete(w)); };
addEventListener("wallet-standard:register-wallet", (e) => e.detail({ register }));
dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: { register } }));

async function connect(owner, say, missing) {
  const usable = [...wallets].filter((w) => w.features["standard:connect"] && w.features["solana:signAndSendTransaction"]);
  if (!usable.length) throw new Error(missing);
  for (const wallet of usable) {
    say(`Asking ${wallet.name} to connect`);
    const { accounts } = await wallet.features["standard:connect"].connect().catch(() => ({ accounts: [] }));
    const account = accounts.find((a) => a.address === owner);
    if (account) return { wallet, account };
  }
  throw new Error("The connected wallet is a different address. Switch to the one you looked up and try again.");
}

async function send({ wallet, account }, instructions) {
  const { value } = await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const [{ signature }] = await wallet.features["solana:signAndSendTransaction"].signAndSendTransaction({ account, transaction: transaction(account.address, instructions, value.blockhash), chain: "solana:mainnet" });
  return encode58(signature);
}

const say = (text, link) => { const p = $("progress"); p.className = "note"; p.innerHTML = esc(text) + (link ? ` <a href="${esc(link)}">See the transaction</a>` : ""); };
const fail = (e) => { say(e.message || "The wallet stopped the request."); $("progress").classList.add("error"); };
