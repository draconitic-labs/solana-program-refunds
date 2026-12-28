"use strict";
// Finds SOL that isn't staked in a wallet's stake accounts and withdraws it.

const STAKE = "Stake11111111111111111111111111111111111111";
const FEE = 1; // percent
const RESERVE = 2282880; // lamports a live stake keeps for rent
const PER_TX = 15; // accounts that fit in one 1,232-byte transaction
const MOST = 300; // accounts checked at once
const shard = (address) => [...address].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 4096, 7);
let summary = {};

const NONE = 0xffffffffffffffffn; // deactivation epoch of a live stake
// What each account can release now, read from the chain. Accounts another wallet has taken over are left out.
async function liveAccounts(owner, list) {
  const { epoch } = await rpc("getEpochInfo", []);
  return (await accounts(list, 200)).filter((a) => a && a.owner === STAKE && a.data.length >= 200).map((a) => {
    const v = new DataView(a.data.buffer, a.data.byteOffset), kind = v.getUint32(0, true), end = v.getBigUint64(172, true);
    const mine = encode58(a.data.slice(44, 76)) === owner && v.getBigInt64(76, true) < Date.now() / 1000 && v.getBigUint64(84, true) < epoch;
    const live = kind === 2 && end === NONE, open = kind === 1 || (kind === 2 && !live && end < epoch);
    return { address: a.address, live, lamports: !mine ? 0 : open ? a.lamports : live ? Math.max(0, a.lamports - Number(v.getBigUint64(156, true)) - RESERVE) : 0 };
  }).filter((a) => a.lamports > 0);
}

const sum = (list) => list.reduce((n, a) => n + a.lamports, 0);
const withdraw = (owner, a) => {
  const data = new Uint8Array(12), v = new DataView(data.buffer);
  v.setUint32(0, 4, true); v.setBigUint64(4, BigInt(a.lamports), true);
  return { program: STAKE, data: [...data], keys: [[a.address, 1], [owner, 1], ["SysvarC1ock11111111111111111111111111111111", 0], ["SysvarStakeHistory1111111111111111111111111", 0], [owner, 1]] };
};
const refund = (owner, list) => [...list.map((a) => withdraw(owner, a)), feeTransfer(owner, Math.floor((sum(list) * FEE) / 100))];

function show(owner, list, balance, all) {
  const usd = (n) => (summary.sol_usd ? `, about $${Math.round((n / 1e9) * summary.sol_usd).toLocaleString("en-US")}` : "");
  $("result").innerHTML = `<div class="block"><h2 class="num" id="total"></h2>
    <p id="after"></p>
    ${all > MOST ? `<p>This wallet has ${all.toLocaleString("en-US")} stake accounts. After these ${MOST}, look it up again for the next ones.</p>` : ""}
    ${balance < 10000 ? "<p>This wallet has no SOL for Solana’s network fee. Send it 0.001 SOL first.</p>" : ""}
    <div class="actions"><button class="key primary" type="button" id="refund">Withdraw with a wallet</button></div>
    <p class="note" id="progress" role="status"></p>
    <div class="scroll"><table class="list"><thead><tr><th scope="col">Stake account</th><th scope="col">Kind</th><th scope="col">Withdraw</th><th scope="col" class="num">SOL</th></tr></thead><tbody>
    ${list.map((a) => `<tr><td>${a.address}</td><td>${a.live ? "Spare" : "Unstaked"}</td><td><input type="checkbox" checked value="${a.address}" aria-label="Withdraw from ${a.address}"></td><td class="num">${sol(a.lamports, 3)}</td></tr>`).join("")}</tbody></table></div></div>`;
  const picked = () => { const on = new Set([...$("result").querySelectorAll("tbody input:checked")].map((i) => i.value)); return list.filter((a) => on.has(a.address)); };
  const count = () => {
    const n = sum(picked());
    $("total").textContent = `${sol(n, 3)} SOL to withdraw${usd(n)}`;
    $("after").textContent = `${sol(n * (1 - FEE / 100), 3)} SOL reaches your wallet after the 1% fee.`;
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
      if (!done) throw new Error("These have already been withdrawn.");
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
    const known = (await (await fetch(`data/stakes/${shard(address)}.json`)).json())[address] || [];
    const live = known.length ? await liveAccounts(address, known.slice(0, MOST).map((k) => k[0])) : [];
    if (!live.length) { $("status").textContent = "No idle SOL in that wallet’s stake accounts."; return; }
    const [wallet] = await accounts([address], 0);
    show(address, live, wallet ? wallet.lamports : 0, known.length);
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
  summary = await (await fetch("data/stakes/summary.json")).json();
  $("f-sol").textContent = `${Math.round(summary.idle).toLocaleString("en-US")} SOL`;
  $("f-extra").textContent = `${Math.round(summary.extra).toLocaleString("en-US")} SOL`;
  $("updated").textContent = `Updated ${summary.updated}.`;
})().catch(() => {}).finally(() => {
  const a = new URLSearchParams(location.search).get("a");
  if (a) { $("address").value = a; lookup(a.trim()); }
});
