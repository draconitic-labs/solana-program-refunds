"use strict";
// Looks up refundable deposits and builds the refund transaction.

const LOADER = "BPFLoaderUpgradeab1e11111111111111111111111";
const PER_TX = 20; // buffers that fit in one 1,232-byte transaction
const shard = (address) => [...address].reduce((n, c) => n + c.charCodeAt(0), 0) % 64;
let summary = {};

// Keep only buffers that still exist and still belong to this owner.
async function liveBuffers(owner, buffers) {
  const found = await accounts(buffers.map((b) => b[0]), 37);
  return found.filter((a) => a && a.owner === LOADER && a.data[0] === 1 && a.data[4] === 1 && encode58(a.data.slice(5, 37)) === owner).map((a) => [a.address, a.lamports]);
}

// Close each buffer to its owner, then send the fee if it is ticked.
const refund = (owner, buffers) => {
  const fee = feeOn(buffers);
  return [...buffers.map((b) => ({ program: LOADER, keys: [[b[0], 1], [owner, 1], [owner, 0]], data: [5, 0, 0, 0] })), ...(fee ? [feeTransfer(owner, fee)] : [])];
};
const feeOn = (list) => ($("fee")?.checked ? Math.floor((total(list) * FEE_PERCENT) / 100) : 0);

async function refundByWallet(owner, buffers) {
  const wallet = await connect(owner, say, "No Solana wallet found in this browser. The command below does the same thing.");
  const live = await liveBuffers(owner, buffers);
  if (!live.length) throw new Error("These buffers have already been closed.");
  let done = 0;
  for (const part of chunks(live, PER_TX)) {
    say(`Check the amounts in ${wallet.wallet.name}, then sign`);
    const signature = await send(wallet, refund(owner, part));
    done += total(part);
    say(`Sent. ${sol(done)} SOL is on its way back.`, `https://solscan.io/tx/${signature}`);
  }
}

const command = (lines) => `<div class="cmd"><pre>${lines}</pre><button class="key small" type="button" data-copy>Copy</button></div>`;
const usd = (lamports) => (summary.sol_usd ? `, about $${Math.round((lamports / 1e9) * summary.sol_usd).toLocaleString("en-US")}` : "");

function show(address, o, viaProgram) {
  const held = total(o.buffers), spare = o.programs.reduce((n, p) => n + p[2], 0);
  const parts = [];
  if (viaProgram) parts.push(`<p>That program is controlled by <a href="?a=${address}">${address}</a>.</p>`);
  if (o.buffers.length) {
    parts.push(`<div class="block"><h2 class="num">${sol(held)} SOL refundable now${usd(held)}</h2>
      <p>${o.buffers.length === 1 ? "One upload buffer" : `${o.buffers.length} upload buffers`} left over from earlier deploys. If an upgrade is waiting for approval, keep the buffer it uses.</p>`);
    if (o.wallet) {
      parts.push(`<div class="actions"><button class="key primary" type="button" id="refund">Refund with a wallet</button>
        <label class="check"><input type="checkbox" id="fee" checked> Include the 5% fee</label></div>
        <p class="note" id="progress" role="status"></p>
        <p>Or run the official command with the deploy key. It closes every buffer that key owns.</p>
        ${command("solana program close --buffers")}`);
    } else {
      parts.push(`<p>The owner is a multisig vault or another program, so the refund is a proposal its members approve. Copy it here and import it as a transaction in Squads.</p>
        <div class="actions">${chunks(o.buffers, PER_TX).map((_, i, all) => `<button class="key${i ? "" : " primary"}" type="button" data-proposal="${i}">Copy proposal${all.length > 1 ? ` ${i + 1} of ${all.length}` : ""}</button>`).join("")}
        <label class="check"><input type="checkbox" id="fee" checked> Include the 5% fee</label></div>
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
  $("refund")?.addEventListener("click", async (e) => {
    e.target.disabled = true;
    await refundByWallet(address, o.buffers).catch(fail);
    e.target.disabled = false;
  });
  document.querySelectorAll("[data-proposal]").forEach((b) => b.addEventListener("click", async () => {
    try {
      const live = await liveBuffers(address, chunks(o.buffers, PER_TX)[+b.dataset.proposal]);
      if (!live.length) throw new Error("These buffers have already been closed.");
      const { value } = await rpc("getLatestBlockhash", []);
      await navigator.clipboard.writeText(encode58(transaction(address, refund(address, live), value.blockhash)));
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
  $("updated").textContent = `Updated ${summary.updated.replace("T", " ").replace("Z", " UTC")}.`;
  drawField();
  addEventListener("resize", drawField);
  document.fonts?.ready.then(drawField);
  const a = new URLSearchParams(location.search).get("a");
  if (a) { $("address").value = a; lookup(a.trim()); }
})();
