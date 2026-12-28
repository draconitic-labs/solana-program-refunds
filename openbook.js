"use strict";
// Shows the OpenBook V1 markets a wallet paid for. Data comes from openbook.py in this repository.
const $ = (id) => document.getElementById(id);
const sol = (n, d = 2) => n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const whole = (n) => Math.round(n).toLocaleString("en-US");
const shard = (address) => [...address].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 1024, 7);
const load = (file) => fetch(`data/openbook/${file}.json`).then((r) => { if (!r.ok) throw new Error("The market data did not load. Try again in a minute."); return r.json(); });
let summary = {};

async function look(address) {
  $("result").hidden = true;
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)) return void ($("status").textContent = "That is not a Solana address.");
  $("status").textContent = "Looking";
  try {
    let wallet = address, part = await load(shard(address));
    if (part.markets[address]) { wallet = part.markets[address]; part = await load(shard(wallet)); }
    if (!part.payers[wallet]) {
      $("status").textContent = summary.matched < summary.markets
        ? `No markets found for this wallet yet. Smaller markets are still being added: ${whole(summary.matched)} of ${whole(summary.markets)} so far.`
        : "This wallet did not pay for any OpenBook V1 market.";
      return;
    }
    $("status").textContent = "";
    const [count, held, loose, rows] = part.payers[wallet];
    const usd = summary.sol_usd ? `, about $${whole((held / 1e9) * summary.sol_usd)}` : "";
    $("result").innerHTML = `<div class="block"><h2 class="num">${sol(held / 1e9)} SOL held in ${count === 1 ? "one market" : `${whole(count)} markets`}${usd}</h2>
      <p>${wallet === address ? "This wallet" : `<a href="?a=${wallet}">${wallet}</a>`} paid for ${count === 1 ? "it" : "them"}. Of that, ${sol(loose / 1e9)} SOL is above today’s rent minimum. The rest would need the ${count === 1 ? "market" : "markets"} to be closed.</p>
      <div class="scroll"><table class="list"><thead><tr><th scope="col">Market</th><th scope="col">Created</th><th scope="col" class="num">&emsp;Above minimum</th><th scope="col" class="num">&emsp;SOL held</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${r[0]}</td><td>${r[3]}</td><td class="num">${sol(r[2] / 1000, 3)}</td><td class="num">${sol(r[1] / 1000, 3)}</td></tr>`).join("")}</tbody></table></div>
      ${count > 200 ? `<p class="note">The 200 largest are listed.</p>` : ""}</div>`;
    $("result").hidden = false;
    $("tell").href = `mailto:openbook@draconitic.com?subject=${encodeURIComponent("Tell me when OpenBook V1 claims open")}&body=${encodeURIComponent(`Wallet: ${wallet}`)}`;
  } catch (e) { $("status").textContent = e.message; }
}

$("lookup").addEventListener("submit", (e) => {
  e.preventDefault();
  const a = $("address").value.trim();
  history.replaceState(null, "", `?a=${encodeURIComponent(a)}`);
  look(a);
});
load("summary").then((s) => {
  summary = s;
  $("f-held").textContent = whole(s.held);
  $("f-loose").textContent = whole(s.loose);
  $("f-held-note").textContent = `SOL held by ${whole(s.markets)} OpenBook V1 markets`;
  $("updated").textContent = `Updated ${s.updated}.`;
}).catch(() => {}).finally(() => {
  const a = new URLSearchParams(location.search).get("a");
  if (a) { $("address").value = a; look(a); }
});
