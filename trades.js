"use strict";
// Finds a wallet's empty Serum and OpenBook order accounts and closes them.

const EXCHANGES = { srmqPvymJeFKQ4zGQed1GFppgkRHL9kaELCbyksJtPX: "OpenBook", "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin": "Serum" };
const PER_TX = 12; // accounts that fit in one 1,232-byte transaction
const MOST = 600; // accounts checked at once
const shard = (address) => [...address].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 4096, 7);
let summary = {};

// Keep accounts that still exist, belong to this wallet, and hold no funds and no orders.
async function liveAccounts(owner, list) {
  const empty = (d) => d.slice(85, 93).every((b) => !b) && d.slice(101, 109).every((b) => !b) && d.slice(109, 125).every((b) => b === 255);
  return (await accounts(list, 125))
    .filter((a) => a && EXCHANGES[a.owner] && encode58(a.data.slice(45, 77)) === owner && empty(a.data))
    .map((a) => ({ address: a.address, lamports: a.lamports, exchange: a.owner, market: encode58(a.data.slice(13, 45)) }));
}

const sum = (list) => list.reduce((n, a) => n + a.lamports, 0);
const refund = (owner, list) => [
  ...list.map((a) => ({ program: a.exchange, keys: [[a.address, 1], [owner, 0], [owner, 1], [a.market, 0]], data: [0, 14, 0, 0, 0] })), // CloseOpenOrders
  feeTransfer(owner, Math.floor((sum(list) * FEE_PERCENT) / 100)),
];

function show(owner, list, balance, all) {
  const held = sum(list), usd = summary.sol_usd ? `, about $${((held / 1e9) * summary.sol_usd).toLocaleString("en-US", { maximumFractionDigits: held > 1e10 ? 0 : 2 })}` : "";
  $("result").innerHTML = `<div class="block"><h2 class="num">${sol(held, 3)} SOL to take back${usd}</h2>
    <p>${list.length === 1 ? "One empty account" : `${list.length.toLocaleString("en-US")} empty accounts`} from past trades. ${sol(held * (1 - FEE_PERCENT / 100), 3)} SOL reaches your wallet after the 5% fee.</p>
    ${all > MOST ? `<p>This wallet has ${all.toLocaleString("en-US")} accounts. After these ${MOST}, look it up again for the next ones.</p>` : ""}
    ${balance < 10000 ? "<p>This wallet has no SOL for Solana’s network fee. Send it 0.001 SOL first.</p>" : ""}
    <div class="actions"><button class="key primary" type="button" id="refund">Refund with a wallet</button></div>
    <p class="note" id="progress" role="status"></p>
    <div class="scroll"><table class="list"><thead><tr><th scope="col">Account</th><th scope="col">Exchange</th><th scope="col" class="num">SOL</th></tr></thead><tbody>
    ${list.slice(0, 200).map((a) => `<tr><td>${a.address}</td><td>${EXCHANGES[a.exchange]}</td><td class="num">${sol(a.lamports, 4)}</td></tr>`).join("")}</tbody></table></div>
    ${list.length > 200 ? `<p class="note">The first 200 are listed. All ${list.length.toLocaleString("en-US")} are included.</p>` : ""}</div>`;
  $("result").hidden = false;
  $("refund").addEventListener("click", async (e) => {
    e.target.disabled = true;
    try {
      const wallet = await connect(owner, say, "No Solana wallet found in this browser. Open this page in your wallet’s own browser, or install its extension.");
      let done = 0;
      for (const part of chunks(list, PER_TX)) {
        const live = await liveAccounts(owner, part.map((a) => a.address));
        if (!live.length) continue;
        say(`Check the amounts in ${wallet.wallet.name}, then sign`);
        const signature = await send(wallet, refund(owner, live));
        done += sum(live);
        say(`Sent. ${sol(done, 3)} SOL of ${sol(held, 3)} is on its way back.`, `https://solscan.io/tx/${signature}`);
      }
      if (!done) throw new Error("These accounts have already been closed.");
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
    const file = await (await fetch(`data/trades/${shard(address)}.json`)).json();
    const live = file[address] ? await liveAccounts(address, file[address].slice(-MOST)) : [];
    if (!live.length) { $("status").textContent = "Nothing is waiting for that wallet. Try another one you traded with."; return; }
    const [wallet] = await accounts([address], 0);
    show(address, live, wallet ? wallet.lamports : 0, file[address].length);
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
  summary = await (await fetch("data/trades/summary.json")).json();
  $("f-sol").textContent = `${Math.round(summary.sol).toLocaleString("en-US")} SOL`;
  $("f-wallets").textContent = summary.wallets.toLocaleString("en-US");
  $("updated").textContent = `Updated ${summary.updated}.`;
})().catch(() => {}).finally(() => {
  const a = new URLSearchParams(location.search).get("a");
  if (a) { $("address").value = a; lookup(a.trim()); }
});
