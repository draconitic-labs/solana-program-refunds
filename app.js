"use strict";
// Looks up refundable deposits and builds the refund transaction. No libraries, so it can be read in one sitting.

const LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";
const SYSTEM = "11111111111111111111111111111111";
const FEE_TO = "2RWKLr4NqDFZ6cBNKKnyvjMvj3dCiWkg4XCNjD1ZJBDG";
const FEE_PERCENT = 5;
const RPC = "https://solana-rpc.publicnode.com";
const PER_TX = 20; // buffers that fit in one 1,232-byte transaction
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

const $ = (id) => document.getElementById(id);
const sol = (lamports, digits = 2) => (lamports / 1e9).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const shard = (address) => [...address].reduce((n, c) => n + c.charCodeAt(0), 0) % 64;
let summary = {};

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

// Keep only buffers that still exist and still belong to this owner.
async function liveBuffers(owner, buffers) {
  const out = [];
  for (let i = 0; i < buffers.length; i += 10) { // the public endpoint answers for ten accounts at a time
    const part = buffers.slice(i, i + 10);
    const { value } = await rpc("getMultipleAccounts", [part.map((b) => b[0]), { encoding: "base64", dataSlice: { offset: 0, length: 37 } }]);
    value.forEach((a, k) => {
      if (!a || a.owner !== LOADER) return;
      const d = Uint8Array.from(atob(a.data[0]), (c) => c.charCodeAt(0));
      if (d[0] === 1 && d[4] === 1 && encode58(d.slice(5, 37)) === owner) out.push([part[k][0], a.lamports]);
    });
  }
  return out;
}

// One legacy transaction: close each buffer to its owner, then optionally send the fee.
function refundTransaction(owner, buffers, fee, blockhash) {
  const keys = [owner, ...buffers.map((b) => b[0]), ...(fee ? [FEE_TO] : []), LOADER, ...(fee ? [SYSTEM] : [])];
  const loader = keys.indexOf(LOADER);
  const instructions = buffers.map((_, i) => [loader, 3, i + 1, 0, 0, 4, 5, 0, 0, 0]); // Close: buffer, recipient, authority
  if (fee) {
    const data = new DataView(new ArrayBuffer(12));
    data.setUint32(0, 2, true); // Transfer
    data.setBigUint64(4, BigInt(fee), true);
    instructions.push([keys.length - 1, 2, 0, keys.indexOf(FEE_TO), 12, ...new Uint8Array(data.buffer)]);
  }
  const message = [1, 0, fee ? 2 : 1, keys.length, ...keys.flatMap((k) => [...decode58(k)]), ...decode58(blockhash), instructions.length, ...instructions.flat()];
  return Uint8Array.from([1, ...new Uint8Array(64), ...message]);
}

const chunks = (list) => Array.from({ length: Math.ceil(list.length / PER_TX) }, (_, i) => list.slice(i * PER_TX, (i + 1) * PER_TX));
const total = (list) => list.reduce((n, b) => n + b[1], 0);
const feeOn = (list) => ($("fee")?.checked ? Math.floor((total(list) * FEE_PERCENT) / 100) : 0);

const wallets = new Set();
const register = (...found) => { found.forEach((w) => wallets.add(w)); return () => found.forEach((w) => wallets.delete(w)); };
addEventListener("wallet-standard:register-wallet", (e) => e.detail({ register }));
dispatchEvent(new CustomEvent("wallet-standard:app-ready", { detail: { register } }));

async function refundByWallet(owner, buffers, say) {
  const usable = [...wallets].filter((w) => w.features["standard:connect"] && w.features["solana:signAndSendTransaction"]);
  if (!usable.length) throw new Error("No Solana wallet found in this browser. The command below does the same thing.");
  let account, wallet;
  for (wallet of usable) {
    say(`Asking ${wallet.name} to connect`);
    const { accounts } = await wallet.features["standard:connect"].connect().catch(() => ({ accounts: [] }));
    if ((account = accounts.find((a) => a.address === owner))) break;
  }
  if (!account) throw new Error("The connected wallet is not the owner of these buffers. Switch to the deploy wallet and try again.");
  const live = await liveBuffers(owner, buffers);
  if (!live.length) throw new Error("These buffers have already been closed.");
  let done = 0;
  for (const part of chunks(live)) {
    say(`Check the amounts in ${wallet.name}, then sign`);
    const { value } = await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]);
    const transaction = refundTransaction(owner, part, feeOn(part), value.blockhash);
    const [{ signature }] = await wallet.features["solana:signAndSendTransaction"].signAndSendTransaction({ account, transaction, chain: "solana:mainnet" });
    done += total(part);
    say(`Sent. ${sol(done)} SOL is on its way back.`, `https://solscan.io/tx/${encode58(signature)}`);
  }
}

const command = (lines) => `<div class="cmd"><pre>${lines}</pre><button class="key small" type="button" data-copy>Copy</button></div>`;
const usd = (lamports) => (summary.sol_usd ? `, about $${Math.round((lamports / 1e9) * summary.sol_usd).toLocaleString("en-US")}` : "");

function show(address, o, viaProgram) {
  const held = total(o.buffers), spare = o.programs.reduce((n, p) => n + p[2], 0);
  const parts = [];
  if (viaProgram) parts.push(`<p>That program is controlled by <a href="?a=${address}">${address}</a>. This is everything the same owner can get back.</p>`);
  if (o.buffers.length) {
    parts.push(`<div class="block"><h2 class="num">${sol(held)} SOL refundable now${usd(held)}</h2>
      <p>${o.buffers.length === 1 ? "One upload buffer" : `${o.buffers.length} upload buffers`} left over from earlier deploys. If an upgrade is waiting for approval, keep the buffer it uses.</p>`);
    if (o.wallet) {
      parts.push(`<div class="actions"><button class="key primary" type="button" id="refund">Refund with a wallet</button>
        <label class="check"><input type="checkbox" id="fee" checked> Send 5% to Draconitic Labs for finding it</label></div>
        <p class="note" id="progress" role="status"></p>
        <p>Or run the official command with the deploy key. It closes every buffer that key owns.</p>
        ${command("solana program close --buffers")}`);
    } else {
      parts.push(`<p>The owner is a multisig vault or another program, so the refund is a proposal its members approve. Copy it here and import it as a transaction in Squads.</p>
        <div class="actions">${chunks(o.buffers).map((_, i, all) => `<button class="key${i ? "" : " primary"}" type="button" data-proposal="${i}">Copy proposal${all.length > 1 ? ` ${i + 1} of ${all.length}` : ""}</button>`).join("")}
        <label class="check"><input type="checkbox" id="fee" checked> Send 5% to Draconitic Labs for finding it</label></div>
        <p class="note" id="progress" role="status"></p>`);
    }
    parts.push(`<div class="scroll"><table class="list"><thead><tr><th scope="col">Buffer</th><th scope="col" class="num">SOL</th></tr></thead><tbody>
      ${o.buffers.map((b) => `<tr><td>${b[0]}</td><td class="num">${sol(b[1], 3)}</td></tr>`).join("")}</tbody></table></div></div>`);
  }
  if (o.programs.length) {
    const old = o.programs.some((p) => p[4] !== 3);
    parts.push(`<div class="block"><h2 class="num">${sol(spare)} SOL returned as you upgrade${usd(spare)}</h2>
      <p>${old ? "Some of these programs use an older bytecode version, so their next upgrade has to be rebuilt with <code>cargo build-sbf --arch v3</code>. " : ""}The spare amount goes to the wallet that pays for the upgrade. If a program is retired, closing it returns the whole deposit and can't be undone.</p>
      <div class="scroll"><table class="list"><thead><tr><th scope="col">Program</th><th scope="col" class="num">Spare SOL</th><th scope="col" class="num">&emsp;Whole deposit</th></tr></thead><tbody>
      ${o.programs.map((p) => `<tr><td>${p[0]}</td><td class="num">${sol(p[2], 3)}</td><td class="num">${sol(p[1], 3)}</td></tr>`).join("")}</tbody></table></div></div>`);
  }
  $("result").innerHTML = parts.join("");
  $("result").hidden = false;
  const say = (text, link) => { const p = $("progress"); p.className = "note"; p.innerHTML = esc(text) + (link ? ` <a href="${esc(link)}">See the transaction</a>` : ""); };
  const fail = (e) => { say(e.message || "The wallet stopped the request."); $("progress").classList.add("error"); };
  $("refund")?.addEventListener("click", async (e) => {
    e.target.disabled = true;
    await refundByWallet(address, o.buffers, say).catch(fail);
    e.target.disabled = false;
  });
  document.querySelectorAll("[data-proposal]").forEach((b) => b.addEventListener("click", async () => {
    try {
      const live = await liveBuffers(address, chunks(o.buffers)[+b.dataset.proposal]);
      if (!live.length) throw new Error("These buffers have already been closed.");
      const { value } = await rpc("getLatestBlockhash", []);
      await navigator.clipboard.writeText(encode58(refundTransaction(address, live, feeOn(live), value.blockhash)));
      say(`Copied. It closes ${live.length} buffers and returns ${sol(total(live) - feeOn(live))} SOL to the vault.`);
    } catch (e) { fail(e); }
  }));
}

async function lookup(address) {
  $("status").className = "note";
  $("status").textContent = "Looking";
  $("result").hidden = true;
  try {
    if (decode58(address).length !== 32) throw new Error("That is not a Solana address.");
    const load = async (a) => (await fetch(`data/${shard(a)}.json`)).json();
    let file = await load(address), owner = address;
    const via = file.programs[address];
    if (via) { owner = via; file = await load(owner); }
    const o = file.owners[owner];
    if (!o) { $("status").textContent = "Nothing is waiting for that address. Try the wallet that deployed the program."; return; }
    show(owner, o, Boolean(via));
    $("status").textContent = "";
    $("result").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  } catch (e) {
    $("status").textContent = e.message;
    $("status").classList.add("error");
  }
}

// One glyph for each upload buffer, heaviest at the right edge.
function drawField() {
  const c = $("field"), box = c.getBoundingClientRect(), dpr = devicePixelRatio || 1, style = getComputedStyle(document.documentElement);
  if (!summary.sizes || !box.width) return;
  c.width = box.width * dpr; c.height = box.height * dpr;
  const g = c.getContext("2d");
  g.scale(dpr, dpr);
  g.font = `13px ${style.getPropertyValue("--font-outlier")}`;
  const cols = Math.floor(box.width / 8), rows = Math.floor(box.height / 16), left = Math.floor(cols * 0.52);
  const cells = [];
  for (let x = cols - 1; x >= left; x--) for (let y = 0; y < rows; y++) cells.push([x, y, (cols - x) / (cols - left) + ((x * 7919 + y * 104729) % 97) / 160]);
  cells.sort((a, b) => a[2] - b[2]);
  summary.sizes.slice(0, cells.length).forEach((size, i) => {
    const level = size > 600 ? 4 : size > 300 ? 3 : size > 120 ? 2 : 1;
    g.fillStyle = style.getPropertyValue(level === 4 ? "--color-accent-deep" : `--color-glyph-${level + 1}`);
    g.fillText("·:+*#"[level], cells[i][0] * 8, cells[i][1] * 16 + 13);
  });
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-copy]");
  if (b) navigator.clipboard.writeText(b.previousElementSibling.textContent).then(() => { b.textContent = "Copied"; setTimeout(() => (b.textContent = "Copy"), 1500); });
});
$("lookup").addEventListener("submit", (e) => {
  e.preventDefault();
  const a = $("address").value.trim();
  history.replaceState(null, "", `?a=${encodeURIComponent(a)}`);
  lookup(a);
});

(async () => {
  summary = await (await fetch("data/summary.json")).json();
  const t = summary.totals;
  $("f-buffers").textContent = `${Math.round(t.buffer_lamports / 1e9).toLocaleString("en-US")} SOL`;
  $("f-buffers-note").textContent = `is sitting in ${t.buffers.toLocaleString("en-US")} upload buffers. Their owners can take it back today.`;
  $("f-spare").textContent = `${Math.round(t.spare_lamports / 1e9).toLocaleString("en-US")} SOL`;
  $("f-spare-note").textContent = `is more than ${t.programs.toLocaleString("en-US")} live programs need to hold. Upgrades return it.`;
  $("updated").textContent = `Chain read ${summary.updated.replace("T", " ").replace("Z", " UTC")}.`;
  drawField();
  addEventListener("resize", drawField);
  document.fonts?.ready.then(drawField);
  const a = new URLSearchParams(location.search).get("a");
  if (a) { $("address").value = a; lookup(a.trim()); }
})();
