# Solana Program Refunds

Get back the SOL that old Solana deploys still hold. Look up a deploy wallet, multisig vault or program ID at https://draconitic-labs.github.io/solana-program-refunds/.

Traded on Serum or OpenBook? See https://draconitic-labs.github.io/solana-program-refunds/trades.html.

Solana holds a refundable deposit for every account. Deploys leave it behind in two places:

- **Upload buffers.** `solana program deploy` uploads the program to a buffer first. When a deploy is interrupted, the buffer stays on chain with the whole deposit. Its owner can close it at any time.
- **Live programs.** Solana cut the deposit rate from 6,960 to 2,575 lamports per byte between September and December 2026. A program deployed earlier still holds the old amount. The `Upgrade` instruction sends the difference to the wallet paying for the upgrade. Since December 10, 2026, upgrades must be built for SBPFv3 (`cargo build-sbf --arch v3`).

On December 28, 2026, buffers held 7,348 SOL and live programs held 41,630 SOL more than they needed.

## Get a refund

The official command closes every buffer owned by your default key and returns the SOL to it:

```bash
solana program show --buffers
solana program close --buffers
```

Close a single buffer with `solana program close <BUFFER_ADDRESS>`. If a multisig is about to approve an upgrade, keep the buffer that upgrade uses.

To refund with a browser wallet or a Squads proposal, use the page. That includes a 5% fee to Draconitic Labs, which you can untick. Only the owner's signature can release a deposit.

## Old Serum and OpenBook trades

Serum v3 and OpenBook v1 opened an "open orders" account for every wallet and market, with a deposit of 0.02335776 SOL. On December 28, 2026, 496,318 wallets held 35,111 SOL in accounts with no funds or orders left in them. The `CloseOpenOrders` instruction (number 14) returns the whole deposit to the owner.

Look up a wallet at https://draconitic-labs.github.io/solana-program-refunds/trades.html. Refunds there include a 5% fee to Draconitic Labs.

## OpenBook V1 markets

750,690 OpenBook V1 markets hold 647,688 SOL that their creators paid in rent. OpenBook has no instruction to return it yet; [issue 59](https://github.com/openbook-dex/program/issues/59) follows that work. Look up what a wallet paid at https://draconitic-labs.github.io/solana-program-refunds/openbook.html.

## Scan from the command line

With Python 3.10 or later:

```bash
python3 scan.py --owner <ADDRESS>   # one owner
python3 scan.py                     # every owner, into data/
```

MIT license.
