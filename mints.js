"use strict";
// Finds the candy machines a wallet controls and closes them.

const MACHINES = { // program: [offset of the owner in the account, first 8 bytes of the account, first 8 bytes of the close instruction]
  cndyAnrLdpjq1Ssp1z8xxDsB8dxe7u4HL5Nxi2K5WXZ: [8, "9b0caae01efacc82", "f1241d6fd01f68d9"],
  cndy3Z4yapfJBmL3ShUp5exZKqR3z33thTzeNMm2gRZ: [8, "33adb17119f16dbd", "f1241d6fd01f68d9"],
  CndyV3LdqHUfDLmE5naZjVN8rBZz4tqhdefbAnjHG3JR: [16, "33adb17119f16dbd", "b712469c946da122"],
  CMACYFENjoBMHzapRXyo1JZkVS6EtaDDzkjMrmQLvr4J: [8, "33adb17119f16dbd", "b712469c946da122"],
};
const PER_TX = 18; // accounts that fit in one 1,232-byte transaction
const MOST = 600; // accounts checked at once
const shard = (address) => [...address].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 256, 7);
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
let summary = {};

// Keep candy machines that still exist and still belong to this wallet.
async function liveAccounts(owner, list) {
  return (await accounts(list, 48))
    .filter((a) => a && MACHINES[a.owner] && hex(a.data.slice(0, 8)) === MACHINES[a.owner][1] && encode58(a.data.slice(MACHINES[a.owner][0], MACHINES[a.owner][0] + 32)) === owner)
    .map((a) => ({ address: a.address, lamports: a.lamports, program: a.owner }));
}

const sum = (list) => list.reduce((n, a) => n + a.lamports, 0);
const refund = (owner, list) => [
  ...list.map((a) => ({ program: a.program, keys: [[a.address, 1], [owner, 1]], data: MACHINES[a.program][2].match(/../g).map((b) => parseInt(b, 16)) })),
  feeTransfer(owner, Math.floor((sum(list) * FEE_PERCENT) / 100)),
];

const minted = (done, total) => (done === null || done === undefined ? (total ? `built for ${total.toLocaleString("en-US")}` : "") : `${done.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`);

function show(owner, list, known, balance, all) {
  const info = new Map(known.map((k) => [k[0], k]));
  const usd = (n) => (summary.sol_usd ? `, about $${Math.round((n / 1e9) * summary.sol_usd).toLocaleString("en-US")}` : "");
  $("result").innerHTML = `<div class="block"><h2 class="num" id="total"></h2>
    <p id="after"></p>
    ${all > MOST ? `<p>This wallet has ${all.toLocaleString("en-US")} candy machines. After these ${MOST}, look it up again for the next ones.</p>` : ""}
    ${balance < 10000 ? "<p>This wallet has no SOL for Solana’s network fee. Send it 0.001 SOL first.</p>" : ""}
    <div class="actions"><button class="key primary" type="button" id="refund">Refund with a wallet</button></div>
    <p class="note" id="progress" role="status"></p>
    <div class="scroll"><table class="list"><thead><tr><th scope="col">Close</th><th scope="col">Collection</th><th scope="col">Minted</th><th scope="col">Candy machine</th><th scope="col" class="num">SOL</th></tr></thead><tbody>
    ${list.map((a) => { const [, , name, done, total] = info.get(a.address); return `<tr><td><input type="checkbox" checked value="${a.address}" aria-label="Close ${esc(name || a.address)}"></td><td>${esc(name || "No name")}</td><td>${minted(done, total)}</td><td>${a.address}</td><td class="num">${sol(a.lamports, 3)}</td></tr>`; }).join("")}</tbody></table></div></div>`;
  const picked = () => { const on = new Set([...$("result").querySelectorAll("tbody input:checked")].map((i) => i.value)); return list.filter((a) => on.has(a.address)); };
  const count = () => {
    const n = sum(picked());
    $("total").textContent = `${sol(n, 3)} SOL to take back${usd(n)}`;
    $("after").textContent = `${sol(n * (1 - FEE_PERCENT / 100), 3)} SOL reaches your wallet after the 5% fee.`;
    $("refund").disabled = !n;
  };
  count();
  $("result").querySelector("tbody").addEventListener("change", count);
  $("result").hidden = false;
  $("refund").addEventListener("click", async (e) => {
    e.target.disabled = true;
    try {
      const wallet = await connect(owner, say, "No Solana wallet found in this browser. Open this page in your wallet’s own browser, or install its extension.");
      const chosen = picked(), held = sum(chosen);
      let done = 0;
      for (const part of chunks(chosen, PER_TX)) {
        const live = await liveAccounts(owner, part.map((a) => a.address));
        if (!live.length) continue;
        say(`Check the amounts in ${wallet.wallet.name}, then sign`);
        const signature = await send(wallet, refund(owner, live));
        done += sum(live);
        say(`Sent. ${sol(done, 3)} SOL of ${sol(held, 3)} is on its way back.`, `https://solscan.io/tx/${signature}`);
      }
      if (!done) throw new Error("These have already been closed.");
    } catch (error) { fail(error); }
    e.target.disabled = false;
  });
}

async function lookup(address) {
  $("status").className = "note";
  $("status").textContent = "Looking";
  $("result").hidden = true;
  try {
    if (decode58(address).length !== 32) throw new Error("That is not a Solana address.");
    const known = (await (await fetch(`data/mints/${shard(address)}.json`)).json())[address] || [];
    const live = known.length ? await liveAccounts(address, known.slice(0, MOST).map((k) => k[0])) : [];
    if (!live.length) { $("status").textContent = "No candy machines are left on that wallet. Try the one that launched the mint."; return; }
    const [wallet] = await accounts([address], 0);
    show(address, live, known, wallet ? wallet.lamports : 0, known.length);
    $("status").textContent = "";
    $("result").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  } catch (e) {
    $("status").textContent = e.message;
    $("status").classList.add("error");
  }
}

$("lookup").addEventListener("submit", (e) => {
  e.preventDefault();
  const a = $("address").value.trim();
  history.replaceState(null, "", `?a=${encodeURIComponent(a)}`);
  lookup(a);
});

(async () => {
  summary = await (await fetch("data/mints/summary.json")).json();
  $("f-sol").textContent = `${Math.round(summary.sol).toLocaleString("en-US")} SOL`;
  $("f-wallets").textContent = summary.wallets.toLocaleString("en-US");
  $("updated").textContent = `Updated ${summary.updated}.`;
})().catch(() => {}).finally(() => {
  const a = new URLSearchParams(location.search).get("a");
  if (a) { $("address").value = a; lookup(a.trim()); }
});
