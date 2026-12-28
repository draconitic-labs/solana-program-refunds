#!/usr/bin/env python3
"""Find refundable deposits in Solana's upgradeable program loader.

Lists every upload buffer and program whose authority can still sign, and what
each one could return. Reads public chain data only. Standard library only.

  python3 scan.py                 write data/ for the web page
  python3 scan.py --owner ADDR    print one owner's refunds
"""
import argparse, base64, datetime, gzip, json, pathlib, struct, sys, time, urllib.request

RPC = "https://api.mainnet-beta.solana.com"
LOADER = "BPFLoaderUpgradeab1e11111111111111111111111"
B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
P = 2**255 - 19
D = -121665 * pow(121666, P - 2, P) % P


def b58(b):
    n, s = int.from_bytes(b, "big"), ""
    while n:
        n, r = divmod(n, 58)
        s = B58[r] + s
    return "1" * (len(b) - len(b.lstrip(b"\0"))) + s


def on_curve(key):
    """True for an ordinary keypair, False for a program-derived address such as a multisig vault."""
    y = int.from_bytes(key, "little") & ((1 << 255) - 1)
    if y >= P:
        return False
    u, v = (y * y - 1) % P, (D * y * y + 1) % P
    x2 = u * pow(v, P - 2, P) % P
    return x2 == 0 or pow(x2, (P - 1) // 2, P) == 1


def get(url, body=None, timeout=300):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None,
                                 headers={"content-type": "application/json", "accept-encoding": "gzip",
                                          "user-agent": "solana-program-refunds/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as f:
        raw = f.read()
        return json.loads(gzip.decompress(raw) if f.headers.get("content-encoding") == "gzip" else raw)


def rpc(method, params, tries=6):
    for i in range(tries):
        try:
            r = get(RPC, {"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
            if "error" in r:
                raise RuntimeError(r["error"])
            return r["result"]
        except Exception as e:
            if i == tries - 1:
                raise
            print(f"{method}: {e}; trying again", file=sys.stderr)
            time.sleep(5 * (i + 1))


def loader_accounts(kind, offset, length):
    f = [{"memcmp": {"offset": 0, "bytes": base64.b64encode(struct.pack("<I", kind)).decode(), "encoding": "base64"}}]
    rows = rpc("getProgramAccounts", [LOADER, {"encoding": "base64", "dataSlice": {"offset": offset, "length": length}, "filters": f}])
    time.sleep(3)
    return [(r["pubkey"], r["account"]["lamports"], r["account"]["space"], base64.b64decode(r["account"]["data"][0])) for r in rows]


def scan():
    rate = rpc("getMinimumBalanceForRentExemption", [0]) // 128
    slot = rpc("getSlot", [])
    program_of = {b58(d[4:36]): key for key, _, _, d in loader_accounts(2, 0, 36)}
    version = {key: struct.unpack("<I", d.ljust(4, b"\0"))[0] for key, _, _, d in loader_accounts(3, 45 + 48, 4)}
    owners = {}

    def owner(key):
        return owners.setdefault(b58(key), {"wallet": on_curve(key), "buffers": [], "programs": []})

    for key, lamports, _, d in loader_accounts(1, 0, 37):
        if len(d) == 37 and d[4] == 1:
            owner(d[5:37])["buffers"].append([key, lamports])
    for key, lamports, space, d in loader_accounts(3, 0, 45):
        if len(d) == 45 and d[12] == 1 and key in program_of:
            spare = max(0, lamports - (space + 128) * rate)
            owner(d[13:45])["programs"].append(
                [program_of[key], lamports, spare, struct.unpack("<Q", d[4:12])[0], version.get(key, 0)])
    for o in owners.values():
        o["buffers"].sort(key=lambda b: -b[1])
        o["programs"].sort(key=lambda p: -p[1])
    buffers = [b for o in owners.values() for b in o["buffers"]]
    programs = [p for o in owners.values() for p in o["programs"]]
    try:
        usd = float(get("https://api.coinbase.com/v2/prices/SOL-USD/spot", timeout=20)["data"]["amount"])
    except Exception:
        usd = None
    return {
        "updated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "slot": slot, "rate": rate, "sol_usd": usd,
        "totals": {"buffers": len(buffers), "buffer_lamports": sum(b[1] for b in buffers),
                   "buffer_owners": sum(1 for o in owners.values() if o["buffers"]),
                   "programs": len(programs), "spare_lamports": sum(p[2] for p in programs),
                   "program_owners": sum(1 for o in owners.values() if o["programs"])},
        "owners": owners,
    }


def shard(address):
    """The page loads one of 64 small files instead of the whole list."""
    return sum(map(ord, address)) % 64


def write(d, out):
    out.mkdir(exist_ok=True)
    shards = [{"owners": {}, "programs": {}} for _ in range(64)]
    for key, o in d["owners"].items():
        shards[shard(key)]["owners"][key] = o
        for p in o["programs"]:
            shards[shard(p[0])]["programs"][p[0]] = key
    # Sizes only, for the field behind the page heading.
    sizes = sorted((b[1] // 10**7 for o in d["owners"].values() for b in o["buffers"]), reverse=True)
    summary = {k: v for k, v in d.items() if k != "owners"} | {"sizes": sizes}
    for name, body in [("summary", summary)] + [(str(i), s) for i, s in enumerate(shards)]:
        tmp = out / (name + ".tmp")
        tmp.write_text(json.dumps(body, separators=(",", ":")))
        tmp.replace(out / (name + ".json"))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--owner", help="print the refunds for one deploy wallet or multisig vault")
    ap.add_argument("--out", default=str(pathlib.Path(__file__).parent / "data"))
    a = ap.parse_args()
    d = scan()
    if a.owner:
        o = d["owners"].get(a.owner) or sys.exit("Nothing found for that address.")
        print(f"{len(o['buffers'])} upload buffers, {sum(b[1] for b in o['buffers']) / 1e9:.3f} SOL refundable now")
        for key, lamports in o["buffers"]:
            print(f"  {key}  {lamports / 1e9:.4f}")
        print(f"{len(o['programs'])} programs, {sum(p[2] for p in o['programs']) / 1e9:.3f} SOL returned at the next upgrade")
        for key, lamports, spare, _, _ in o["programs"]:
            print(f"  {key}  {spare / 1e9:.4f} spare of {lamports / 1e9:.4f}")
    else:
        write(d, pathlib.Path(a.out))
        print(json.dumps(d["totals"]), d["updated"])
