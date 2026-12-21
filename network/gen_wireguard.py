"""Generate WireGuard configs for the DOS EMERGENCY VPN (hub-and-spoke).

Why hub-and-spoke: the barangay hall usually has no public IP (CGNAT), so every device
(the hall server, the command PC and each outpost phone) dials OUT to one "hub" that has a
public address (a small cloud VPS, or the hall router if your ISP gives a public IP).

Usage (from any folder):
  python gen_wireguard.py --endpoint vpn.example.com:51820 --outposts 6
  python gen_wireguard.py --endpoint 203.0.113.10:51820 --outposts 8 --command-pcs 2

Writes the configs to ./wg-out/ (keep that folder private: it contains private keys).
"""
import argparse
import base64
import ipaddress
import os
import stat
from pathlib import Path

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey


def keypair():
    priv = X25519PrivateKey.generate()
    raw_priv = priv.private_bytes(serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption())
    raw_pub = priv.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    return base64.b64encode(raw_priv).decode(), base64.b64encode(raw_pub).decode()


def psk():
    return base64.b64encode(os.urandom(32)).decode()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--endpoint", required=True, help="hub public address and port, e.g. vpn.example.com:51820")
    ap.add_argument("--outposts", type=int, default=6, help="number of outpost phones/computers")
    ap.add_argument("--command-pcs", type=int, default=1, help="number of command-center computers/TV")
    ap.add_argument("--subnet", default="10.10.0.0/24")
    ap.add_argument("--out", default="wg-out")
    args = ap.parse_args()

    net = ipaddress.ip_network(args.subnet)
    hosts = list(net.hosts())
    hub_ip, server_ip = hosts[0], hosts[1]            # .1 hub, .2 hall server
    pc_ips = hosts[2:2 + args.command_pcs]            # .3 ... command PCs
    outpost_ips = hosts[10:10 + args.outposts]        # .11 ... outposts
    if len(outpost_ips) < args.outposts:
        raise SystemExit("Subnet is too small for that many outposts")
    prefix = net.prefixlen
    port = args.endpoint.rsplit(":", 1)[1]

    hub_priv, hub_pub = keypair()
    peers = [("server", server_ip, "Hall server")]
    peers += [(f"command-pc{n + 1}", ip, f"Command PC / TV {n + 1}") for n, ip in enumerate(pc_ips)]
    peers += [(f"outpost{n + 1}", ip, f"Outpost {n + 1}") for n, ip in enumerate(outpost_ips)]

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    hub_peers = []
    for name, ip, label in peers:
        priv, pub = keypair()
        shared = psk()
        hub_peers.append(f"# {label}\n[Peer]\nPublicKey = {pub}\nPresharedKey = {shared}\nAllowedIPs = {ip}/32\n")
        conf = (
            f"# {label} - DOS EMERGENCY VPN\n[Interface]\nPrivateKey = {priv}\nAddress = {ip}/{prefix}\n\n"
            f"[Peer]\n# hub\nPublicKey = {hub_pub}\nPresharedKey = {shared}\n"
            f"AllowedIPs = {net}\nEndpoint = {args.endpoint}\nPersistentKeepalive = 25\n"
        )
        (out / f"{name}.conf").write_text(conf)

    hub = (
        f"# DOS EMERGENCY VPN hub (put this on the VPS or router)\n[Interface]\nPrivateKey = {hub_priv}\n"
        f"Address = {hub_ip}/{prefix}\nListenPort = {port}\n"
        "# Linux hub: let VPN peers reach each other through the hub\n"
        "PostUp = iptables -A FORWARD -i %i -o %i -j ACCEPT\n"
        "PostDown = iptables -D FORWARD -i %i -o %i -j ACCEPT\n\n" + "\n".join(hub_peers)
    )
    (out / "hub.conf").write_text(hub)

    for f in out.glob("*.conf"):
        try:
            f.chmod(stat.S_IRUSR | stat.S_IWUSR)
        except OSError:
            pass

    (out / "ADDRESSES.txt").write_text(
        "VPN address plan\n"
        f"  hub            {hub_ip}\n  hall server    {server_ip}   <- outposts use http(s)://{server_ip}:8000\n"
        + "".join(f"  command-pc{n + 1}   {ip}\n" for n, ip in enumerate(pc_ips))
        + "".join(f"  outpost{n + 1}       {ip}\n" for n, ip in enumerate(outpost_ips))
    )
    print(f"Created {len(peers) + 1} config files in {out.resolve()}")
    print((out / "ADDRESSES.txt").read_text())
    print("Keep this folder private. Delete it after the configs are installed.")


if __name__ == "__main__":
    main()
