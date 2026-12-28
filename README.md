# Solana Program Refunds

Look up a Solana deploy wallet, multisig vault or program ID and see how much SOL its old deploys can return. The page is at https://draconitic-labs.github.io/solana-program-refunds/.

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

The page can also build the transaction for a browser wallet, or as a proposal to import into Squads. Those include a 5% fee to Draconitic Labs, shown before you sign, and you can untick it.

## Run the scan yourself

You need Python 3.10 or later and nothing else.

```bash
python3 scan.py --owner <ADDRESS>   # one owner
python3 scan.py                     # refresh data/ for the page
python3 -m http.server              # then open http://localhost:8000
```

A scan takes about 90 seconds against the public Solana endpoint.

## Files

- `scan.py` reads the loader's accounts and writes `data/`.
- `app.js` does the lookup and builds the refund transaction. It has no dependencies.

MIT license.
