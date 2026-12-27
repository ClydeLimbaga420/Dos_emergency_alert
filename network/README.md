# Network design, VPN and hardware

## The one rule
An outpost can only raise an alert if its phone has a **network path to the server at the barangay hall**.
The software cannot create that path. This design gives each outpost one of three paths:

```
                         BARANGAY HALL
   Internet (ISP) ──── Router (WireGuard) ──── Managed switch ──┬── Server (UPS)
                                                                 ├── Command PC
                                                                 ├── Android TV (Wi-Fi/Ethernet)
                                                                 └── Wi-Fi AP + bridge radio(s) (PtP/PtMP)
                                                                         │ 5 GHz wireless link
  Path A: internet + VPN ──────────────┐                                 ▼
  (phone on Wi-Fi/LTE → WireGuard)     │                     Path B: wireless bridge (no internet needed)
                                       ▼                     outpost radio → small Wi-Fi AP → phone
                                VPN hub (VPS or router)
                                10.10.0.1  ◄── hall server dials OUT to it (works behind CGNAT)
```

| Path | When | Needs internet at outpost? | Works if hall ISP is down? |
|---|---|---|---|
| A. Internet + WireGuard | Outpost has Wi-Fi or mobile data | yes | **No** (hub is on the internet) |
| B. Wireless bridge | Line of sight to the hall or a relay | no | **Yes** |
| C. Both | Important outposts | optional | **Yes** (use B), A as backup |

Give important outposts Path B plus Path A. Also keep a phone number or SMS fallback: an emergency
system should never depend on one channel.

## IP plan
| Network | Range | Notes |
|---|---|---|
| Hall LAN | 192.168.10.0/24 | router .1, **server .10 (fixed)**, command PC .20, TV .30, AP .40 |
| Bridged outposts | 192.168.20.0/24 | one /29 per outpost is tidy: .8-.15, .16-.23 ... |
| VPN | 10.10.0.0/24 | hub .1, **server .2**, command PCs .3+, outposts .11+ |

Set `HOST=0.0.0.0` (default) so the server answers on all of these.

## Path A: VPN with WireGuard (hub and spoke)
Most home/barangay ISPs use CGNAT (no public IP), so nobody can dial *in* to the hall. Instead every device
dials *out* to one hub that has a public address.

**Hub choices**
1. **Small cloud VPS** (about the cheapest tier is enough, Ubuntu 22.04/24.04): works behind CGNAT. Recommended.
2. **The hall router**, only if the ISP gives a public IP and the router supports WireGuard.
3. **Tailscale** (no hub to manage): see "Quick path" below.

### Steps with a VPS hub
1. On the server PC (needs Python and the server's `.venv`), generate every config:
   ```
   cd network
   ..\server\.venv\Scripts\python gen_wireguard.py --endpoint YOUR-VPS-IP:51820 --outposts 6
   ```
   Files appear in `network\wg-out\`: `hub.conf`, `server.conf`, `command-pc1.conf`, `outpost1.conf`, ...
2. **VPS** (Ubuntu):
   ```
   sudo apt update && sudo apt install -y wireguard
   sudo cp hub.conf /etc/wireguard/wg0.conf && sudo chmod 600 /etc/wireguard/wg0.conf
   echo "net.ipv4.ip_forward=1" | sudo tee /etc/sysctl.d/99-wg.conf && sudo sysctl --system
   sudo ufw allow 51820/udp && sudo ufw allow OpenSSH && sudo ufw enable
   sudo systemctl enable --now wg-quick@wg0
   ```
3. **Hall server (Windows):** install WireGuard from wireguard.com/install, *Import tunnel(s) from file* `server.conf`,
   and run **as a service** so it starts at boot (Administrator Command Prompt):
   `"C:\Program Files\WireGuard\wireguard.exe" /installtunnelservice C:\path\to\server.conf`
4. Run `network\allow_vpn_firewall.bat` as Administrator: it opens port 8000 **only** to the VPN and hall networks.
5. **Phones:** install the WireGuard app, *Add tunnel > Import from file* the matching `outpostN.conf`
   (send it privately, then delete it from chat apps), and switch it on. Consider "Always-on VPN" in Android settings.
6. In the outpost app use `https://10.10.0.2:8000`.
7. Delete `wg-out` from the PC once everything is installed (it holds private keys).

Calls between VPN devices travel through the VPN (routed via the hub), so **no TURN server is needed**.
Video needs roughly 1 to 2 Mbps each way; a basic VPS has plenty of bandwidth for a few calls.

### Quick path: Tailscale
Install Tailscale on the server, command PC and outpost phones, sign in to one account. Use the server's
`100.x.y.z` address. For a certificate phones trust automatically run on the server (after enabling HTTPS and
MagicDNS in the Tailscale admin page): `tailscale cert <machine>.<tailnet>.ts.net`, then point
`SSL_CERTFILE` and `SSL_KEYFILE` in `.env` at the two files it writes and use that name in the app.
Renew roughly every 60 days.

## HTTPS (required for camera, microphone and GPS)
Browsers and Android WebView only allow camera, microphone and GPS on `https://` pages.
- **Self-signed (any network):** run `server\make_cert.bat`, enter all the addresses (e.g. `192.168.10.10 10.10.0.2`),
  restart the server. Give the printed fingerprint to the Android app. On a PC browser accept the warning once.
- **Trusted certificate:** use the Tailscale route above (free), or a domain name with Let's Encrypt on the VPS.

## Path B: wireless bridges (no internet needed)
For outposts more than 5 km away with no internet. Typical gear: 5 GHz **dish CPE** radios (23 to 25 dBi)
in the class of Ubiquiti LiteBeam/NanoBeam or TP-Link CPE510/710.
- **Point to point (one outpost):** one radio at each end, one as Access Point, the other Station.
- **Point to multipoint (many outposts):** one **sector antenna** + AP radio at the hall (or a hilltop relay),
  and a CPE at each outpost.
- **Line of sight is mandatory.** Hills, trees and buildings block 5 GHz. Do a site survey first: use Google Earth
  elevation profile or the radio vendor's planning tool, and test with a borrowed pair of radios before buying many.
  Keep 60% of the first Fresnel zone clear. If hills block the path, add a **relay** on a high point with power.
- Mount high and rigid on a pole or mast, aim carefully, use weatherproof (outdoor-rated) Ethernet, and ground
  the mast and cable shield for lightning protection. Use PoE injectors inside the building.
- Put each bridge on its own channel with 20 or 40 MHz width and fixed security (WPA2/WPA3 passphrase or vendor encryption).
  Check the current Philippine NTC rules on 5 GHz channels and transmit power before installing.
- At the outpost, connect the radio's LAN port to a small Wi-Fi router in **access point mode**
  (no DHCP, or let the hall router serve DHCP over the link) so phones join "DOS-Outpost-N".

**Cheaper alternative for some outposts:** an LTE/4G router (or just the phone's own data) plus the WireGuard VPN.
Check mobile signal strength at the outpost first.

## Recommended hardware (budget-conscious)
| Item | Specification | Notes |
|---|---|---|
| Server | Used mini PC or desktop, Intel i5 (8th gen+), 8 GB RAM, 256 GB SSD, wired Ethernet, Windows 10/11 Pro (or Ubuntu LTS) | BIOS: **power on after AC loss**. Disable sleep. |
| UPS (server side) | 1000 VA / 600 W line-interactive, or larger | Powers server, router, switch, PoE injectors. Measure the real load with a plug-in watt meter; expect roughly 45 to 90 minutes for about 80 W. Test it (see TEST_PLAN). |
| Router | Any router with WireGuard (OpenWrt/GL.iNet/MikroTik/Ubiquiti), wired gigabit | VPN can also run only on the server PC and phones. |
| Managed switch | 8-port gigabit smart/managed (VLAN capable) | One port per device, PoE optional. |
| Command PC | Any PC with a modern Chrome/Edge, webcam, headset | Speakers for the alarm. |
| TV | Android TV with Chrome or a TV browser | Opens `https://<server>:8000/dashboard/tv.html`. Sign in once with the `display` account. A cheap TV stick works. |
| Outpost phone | Android 8+, 3 GB RAM, working GPS, camera | Keep on charger or with a power bank. Disable battery optimisation for the app. |
| Outpost power | UPS or 12 V battery + charger for the **radio and AP** | Many outposts lose power first, so protect the network gear. Solar optional. |
| Wireless links | See Path B | |

Paid items: hardware, ISP/mobile data, a VPS if you choose that hub (a few dollars a month), optionally a domain name.
Everything in the software (FastAPI, SQLite, WireGuard, Tailscale personal tier, Leaflet/OpenStreetMap) is free.
Map tiles are fetched through this server's `/tiles` proxy and cached on disk (30 days) with an identifying
User-Agent/Referer, following OpenStreetMap's tile usage policy. Tiles downloaded while online keep working
offline; if no cached tile exists, the dashboard still shows the grid view and exact coordinates.

## Optional TURN server
Only if some devices are **not** on the VPN and sit behind strict mobile networks. On the VPS: `sudo apt install coturn`,
set `listening-port=3478`, `fingerprint`, `lt-cred-mech`, `realm=dos`, `user=dos:CHANGE_ME`, `no-cli`, open UDP/TCP 3478
and a relay range, then in the server `.env`: `TURN_URL=turn:YOUR-VPS-IP:3478`, `TURN_USERNAME=dos`, `TURN_PASSWORD=CHANGE_ME`.
