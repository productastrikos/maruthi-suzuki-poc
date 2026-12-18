"""Edge gateway agent: polls the lift sensors once a second and publishes to the platform ingest APIs.

Production (pm2):  PORT=4376 pm2 start start_gateway.sh --name "maruthi_gw_4376"

Settings (environment or .env.production):
  PLATFORM_URL          internal URL of the platform API          (required)
  PORT / GATEWAY_PORT   local status port for this process         (required)
  SAFETY_DEMO_DELAY     s after start until GF-L05 holds a car without locks (-1 = off, default 75)
  SAFETY_DEMO_EVERY_MIN repeat that safety event every N minutes (0 = off, default 60)

On start-up it uploads its store-and-forward buffer (readings since the platform's history ends)
through the batch endpoint, then streams live, one request per sensor reading.
"""
import argparse
import asyncio
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from shared.envfile import env_int, load_env  # noqa: E402

load_env(".env.local", ".env.production")

import httpx  # noqa: E402

from shared.registry import DEVICE_API_KEY, LIFTS  # noqa: E402
from simulator.lift_agent import LiftAgent, Supply  # noqa: E402

ENDPOINTS = {
    "energy-meter": "/api/v1/telemetry/energy-meter",
    "hydraulic-pressure": "/api/v1/telemetry/hydraulic-pressure",
    "oil-health": "/api/v1/telemetry/oil-health",
    "lock-status": "/api/v1/telemetry/lock-status",
    "phase-monitor": "/api/v1/telemetry/phase-monitor",
    "gateway-heartbeat": "/api/v1/devices/gateway/heartbeat",
    "nut-gap": "/api/v1/telemetry/nut-gap",
    "motor-temp": "/api/v1/telemetry/motor-temp",
    "vibration": "/api/v1/telemetry/vibration",
    "carriage-height": "/api/v1/telemetry/carriage-height",
    "reed-switch": "/api/v1/telemetry/reed-switch",
    "edge-event": "/api/v1/devices/gateway/edge-event",
}
STATUS = {"state": "starting", "gateways": len(LIFTS), "streaming": 0, "posts": 0, "errors": 0, "since": time.time()}


async def wait_for_platform(client):
    n = 0
    while True:
        try:
            r = await client.get("/api/health")
            if r.status_code == 200:
                return r.json()
        except httpx.HTTPError:
            pass
        if n % 30 == 0:
            print(f"[gateways] waiting for platform at {client.base_url} ...", flush=True)
        n += 1
        await asyncio.sleep(1)


async def sync_availability(client, agents, t):
    try:
        r = await client.get("/api/v1/lifts/availability")
        state = r.json()
    except Exception:
        return
    faults = set(state.get("_gateway_faults", []))
    greased = state.get("_greased", {})
    tests = state.get("_edge_tests", {})
    for a in agents:
        a.set_out_of_service(state.get(a.id) == "down", t)
        a.dead = a.id in faults
        a.set_greased(greased.get(a.id))
        tst = tests.get(a.id) or {}
        if tst.get("sync_mm") is not None:
            a.extra_sync = float(tst["sync_mm"])
        if tst.get("current_x") is not None:
            a.extra_current = float(tst["current_x"])


async def upload_backlog(client, agents, t_from, t_to):
    buffers = {a.gw: [] for a in agents}
    t = t_from
    while t < t_to:
        for a in agents:
            recs = a.step(t)
            if a.dead:
                continue
            for ep, p in recs:
                buffers[a.gw].append({"endpoint": ep, "payload": p})
        t += 1.0
    sent = 0
    for gw, recs in buffers.items():
        for k in range(0, len(recs), 800):
            chunk = recs[k:k + 800]
            r = await client.post("/api/v1/telemetry/batch", json={"gateway_id": gw, "records": chunk})
            r.raise_for_status()
            sent += len(chunk)
    return sent, t


async def publish(client, agent, records, pending):
    for ep, payload in records:
        try:
            r = await client.post(ENDPOINTS[ep], json=payload)
            STATUS["posts"] += 1
            if r.status_code >= 500:
                pending.append({"endpoint": ep, "payload": payload})
        except httpx.HTTPError:
            STATUS["errors"] += 1
            pending.append({"endpoint": ep, "payload": payload})


async def flush_pending(client, gw, pending):
    if not pending:
        return
    chunk = pending[:800]
    try:
        r = await client.post("/api/v1/telemetry/batch", json={"gateway_id": gw, "records": chunk})
        if r.status_code < 300:
            del pending[:len(chunk)]
    except httpx.HTTPError:
        pass


async def status_server(port):
    """Tiny local status endpoint so pm2 / ops can check this process (not exposed publicly)."""
    async def handle(reader, writer):
        try:
            await reader.read(1024)
            body = json.dumps({**STATUS, "uptime_s": round(time.time() - STATUS["since"])}).encode()
            writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: "
                         + str(len(body)).encode() + b"\r\nConnection: close\r\n\r\n" + body)
            await writer.drain()
        finally:
            writer.close()
    server = await asyncio.start_server(handle, os.environ.get("GATEWAY_HOST", "127.0.0.1"), port)
    return server


async def main(base_url, port, backlog_from, safety_delay, safety_every_min):
    await status_server(port)
    headers = {"X-Device-Key": DEVICE_API_KEY, "User-Agent": "WIN-GW/2.4.1"}
    limits = httpx.Limits(max_connections=48, max_keepalive_connections=48)
    async with httpx.AsyncClient(base_url=base_url, headers=headers, timeout=8, limits=limits) as client:
        health = await wait_for_platform(client)
        now = time.time()
        # store-and-forward: fill the gap since the platform's history ends, unless live data is already flowing
        if backlog_from is None and not health.get("last_packet") and health.get("history_until"):
            hu = float(health["history_until"])
            if now - 3 * 3600 < hu < now:
                backlog_from = hu
        t0 = backlog_from or now
        supply = Supply()
        agents = [LiftAgent(m, supply, t0) for m in LIFTS]
        await sync_availability(client, agents, t0)
        if backlog_from and backlog_from < now - 5:
            STATUS["state"] = "uploading buffer"
            n, _ = await upload_backlog(client, agents, backlog_from, now)
            print(f"[gateways] store-and-forward upload: {n} readings", flush=True)
        by_id = {a.id: a for a in agents}
        live_start = time.time()
        next_safety = None
        if safety_delay is not None and "GF-L05" in by_id:
            by_id["GF-L05"].stage_unlocked_hold(live_start, safety_delay)
            if safety_every_min:
                next_safety = live_start + safety_delay + safety_every_min * 60
        STATUS["state"] = "streaming"
        print(f"[gateways] {len(agents)} gateways streaming live to {base_url}", flush=True)
        pending = {a.gw: [] for a in agents}
        tick = 0
        next_t = time.time()
        while True:
            t = time.time()
            batch = []
            for a in agents:
                recs = a.step(t)
                if a.dead:                       # gateway has no power / no network: nothing leaves the site
                    continue
                if not a.link_up(t):             # weak 4G: keep readings in the gateway buffer
                    a.buffer.extend({"endpoint": ep, "payload": p} for ep, p in recs)
                    continue
                if a.buffer:                     # link back: upload buffered readings first (store-and-forward)
                    pending[a.gw][:0] = a.buffer
                    a.buffer = []
                    await flush_pending(client, a.gw, pending[a.gw])
                batch.append((a, recs))
            STATUS["streaming"] = len(batch)
            await asyncio.gather(*(publish(client, a, recs, pending[a.gw]) for a, recs in batch))
            tick += 1
            if tick % 5 == 0:
                await sync_availability(client, agents, t)
                await asyncio.gather(*(flush_pending(client, gw, p) for gw, p in pending.items() if p))
            if next_safety and t >= next_safety:
                by_id["GF-L05"].stage_unlocked_hold(t, 30)
                next_safety = t + safety_every_min * 60
            next_t += 1.0
            await asyncio.sleep(max(0.05, next_t - time.time()))
            if time.time() - next_t > 5:      # we fell behind (sleep / overload)
                next_t = time.time()


def cli():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default=os.environ.get("PLATFORM_URL"))
    ap.add_argument("--port", type=int, default=None)
    ap.add_argument("--backlog-from", type=float, default=None)
    ap.add_argument("--safety-demo-delay", type=float, default=float(os.environ.get("SAFETY_DEMO_DELAY", "75")),
                    help="seconds until GF-L05 raises a car without engaging the locks (negative = off)")
    ap.add_argument("--safety-every-min", type=float, default=float(os.environ.get("SAFETY_DEMO_EVERY_MIN", "60")))
    a = ap.parse_args()
    if not a.url:
        raise SystemExit("PLATFORM_URL is not set (see .env.production)")
    port = a.port or env_int("PORT", env_int("GATEWAY_PORT"))
    delay = None if a.safety_demo_delay < 0 else a.safety_demo_delay
    try:
        asyncio.run(main(a.url.rstrip("/"), port, a.backlog_from, delay, a.safety_every_min if delay is not None else 0))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    cli()
