# Solana Program Refunds

Get back the SOL that old Solana deploys still hold. Look up a deploy wallet, multisig vault or program ID at https://draconitic-labs.github.io/solana-program-refunds/.

Launched an NFT mint? See https://draconitic-labs.github.io/solana-program-refunds/mints.html.

Staked SOL in the past? See https://draconitic-labs.github.io/solana-program-refunds/stakes.html.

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

## Candy machines from old NFT mints

A candy machine stored every name and link in its mint, so one built for 10,000 NFTs usually holds about 16.7 SOL. On December 28, 2026, 14,497 wallets held 28,810 SOL in 42,693 candy machines (v1, v2, v3 and Core). The `withdraw` instruction (`withdraw_funds` in v1 and v2) closes the account and returns the whole deposit to the wallet that controls it. NFTs already minted aren't affected, and the mint can't be reopened.

Look up a wallet at https://draconitic-labs.github.io/solana-program-refunds/mints.html. Refunds there include a 5% fee to Draconitic Labs.

## Idle SOL in stake accounts

When a stake finishes unstaking, the SOL stays in its stake account until the owner withdraws it. On December 28, 2026, 117,481 wallets held 2,762,299 SOL that had finished unstaking over 30 epochs earlier. Another 160,947 wallets held 1,004,931 SOL that sits unstaked beside a live stake, such as MEV tips paid by Jito.

Look up a wallet at https://draconitic-labs.github.io/solana-program-refunds/stakes.html. It withdraws from up to 15 accounts per signature, with a 1% fee to Draconitic Labs. For one account, `solana withdraw-stake <STAKE_ACCOUNT> <RECIPIENT> ALL` does the same without a fee.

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
