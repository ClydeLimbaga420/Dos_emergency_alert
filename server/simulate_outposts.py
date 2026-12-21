"""Load test: many outposts raise alerts at the same moment while a dispatcher watches live.

Usage:
  python simulate_outposts.py --url http://localhost:8000 --admin admin --outposts 12
(prompts for the admin password, or set DOS_ADMIN_PASSWORD). Creates temporary outposts SIM1..SIMn,
fires one alert from each simultaneously, checks that the dispatcher's live feed received every one,
reports the delay, then resolves the test incidents and disables the temporary accounts.
"""
import argparse
import asyncio
import getpass
import json
import os
import secrets
import statistics
import sys
import time

import httpx
import websockets


async def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:8000")
    ap.add_argument("--admin", default="admin")
    ap.add_argument("--outposts", type=int, default=10)
    args = ap.parse_args()
    password = os.environ.get("DOS_ADMIN_PASSWORD") or getpass.getpass(f"Password for {args.admin}: ")
    base = args.url.rstrip("/")
    ws_url = base.replace("http", "ws", 1) + "/ws?token="
    sim_password = "Sim-" + secrets.token_hex(8)
    tag = secrets.token_hex(2)

    async with httpx.AsyncClient(base_url=base, timeout=20, verify=False) as c:
        r = await c.post("/api/auth/login", json={"username": args.admin, "password": password})
        if r.status_code != 200:
            print("Admin login failed:", r.text); return 1
        admin = {"Authorization": "Bearer " + r.json()["access_token"]}

        outposts, users = [], []
        for n in range(1, args.outposts + 1):
            o = (await c.post("/api/outposts", headers=admin, json={"code": f"SIM{tag}{n}", "name": f"Simulated outpost {n}"})).json()
            u = (await c.post("/api/users", headers=admin, json={"username": f"sim{tag}{n}", "password": sim_password, "full_name": f"Sim {n}", "role": "outpost", "outpost_id": o["id"]})).json()
            outposts.append(o); users.append(u)

        tokens = []
        for u in users:
            r = await c.post("/api/auth/login", json={"username": u["username"], "password": sim_password})
            tokens.append(r.json()["access_token"])

        received, latency, sent_at = {}, [], {}
        async with websockets.connect(ws_url + admin["Authorization"].split()[1]) as ws:
            await ws.recv()  # connected

            async def listen():
                async for raw in ws:
                    m = json.loads(raw)
                    if m.get("type") == "new_incident":
                        ref = m["incident"]["outpost"]["code"]
                        received[ref] = m["incident"]["id"]
                        if ref in sent_at:
                            latency.append(time.perf_counter() - sent_at[ref])

            listener = asyncio.create_task(listen())

            async def fire(n):
                code = outposts[n]["code"]
                sent_at[code] = time.perf_counter()
                r = await c.post("/api/incidents", headers={"Authorization": "Bearer " + tokens[n]},
                                 json={"category": ["fire", "accident", "medical", "crime", "other"][n % 5],
                                       "description": "[SIMULATION] load test", "latitude": 9.65, "longitude": 123.4})
                return r.status_code

            codes = await asyncio.gather(*(fire(n) for n in range(args.outposts)))
            await asyncio.sleep(3)
            listener.cancel()

        ok_http = sum(1 for s in codes if s == 201)
        print(f"Alerts accepted by the server : {ok_http}/{args.outposts}")
        print(f"Alerts seen on dispatcher feed: {len(received)}/{args.outposts}")
        if latency:
            print(f"Delivery delay (s): avg {statistics.mean(latency):.3f}, max {max(latency):.3f}")

        # clean up test data
        for inc_id in received.values():
            await c.patch(f"/api/incidents/{inc_id}/status", headers=admin, json={"status": "resolved", "note": "simulation cleanup"})
        for u in users:
            await c.patch(f"/api/users/{u['id']}", headers=admin, json={"is_active": False})
        for o in outposts:
            await c.patch(f"/api/outposts/{o['id']}", headers=admin, json={"is_active": False})

        passed = ok_http == args.outposts and len(received) == args.outposts
        print("RESULT:", "PASS" if passed else "FAIL")
        return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
