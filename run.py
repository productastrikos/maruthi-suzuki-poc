"""Local all-in-one launcher (laptop demo): loads history, starts the platform API (which also
serves the built dashboard) and the gateway process, then opens the browser.

Ports come from .env.production (BACKEND_PORT / GATEWAY_PORT); on the server use pm2 instead (DEPLOY.md).

    python run.py              fresh start (history re-anchored to now)
    python run.py --keep       keep the existing database
    python run.py --no-browser
"""
import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from shared.envfile import env_int, load_env  # noqa: E402

load_env(".env.local", ".env.production")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=env_int("BACKEND_PORT"))
    ap.add_argument("--gateway-port", type=int, default=env_int("GATEWAY_PORT"))
    ap.add_argument("--url", default=os.environ.get("PLATFORM_URL"), help="URL the gateways post to (PLATFORM_URL)")
    ap.add_argument("--keep", action="store_true", help="keep existing data instead of reloading history")
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--safety-demo-delay", type=float, default=float(os.environ.get("SAFETY_DEMO_DELAY", "75")),
                    help="seconds after start until GF-L05 shows the lock-not-engaged event (-1 = off)")
    a = ap.parse_args()

    if not (ROOT / "frontend" / "dist" / "index.html").exists():
        print("dashboard build not found - run:  cd frontend && npm install && npm run build:local")

    py = sys.executable
    if not a.url:
        raise SystemExit("PLATFORM_URL is not set (see .env.production)")
    base = a.url.rstrip("/")
    env = {**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8", "SERVE_FRONTEND": "1",
           "PORT": str(a.port), "SEED_ON_START": "0" if a.keep else "1", "DAILY_RESET_HOUR": "-1"}
    api = subprocess.Popen([py, "-m", "backend.server"], cwd=ROOT, env=env)
    genv = {**env, "PORT": str(a.gateway_port), "PLATFORM_URL": base}
    gw = subprocess.Popen([py, "-m", "simulator.gateway", "--safety-demo-delay", str(a.safety_demo_delay)], cwd=ROOT, env=genv)

    print("  waiting for gateways to connect ...", flush=True)
    t0 = time.time()
    while time.time() - t0 < 180 and api.poll() is None:
        try:
            with urllib.request.urlopen(f"{base}/api/v1/devices", timeout=3) as r:
                if json.load(r)["summary"]["gateways_online"] >= 15:
                    break
        except Exception:
            pass
        time.sleep(1)
    print(f"\n  Dashboard  ->  {base}/\n  API docs   ->  {base}/docs\n  Ctrl+C to stop\n", flush=True)
    if not a.no_browser:
        webbrowser.open(base + "/")
    try:
        while api.poll() is None and gw.poll() is None:
            time.sleep(1)
    except KeyboardInterrupt:
        pass
    finally:
        for p in (gw, api):
            if p.poll() is None:
                p.terminate()
        for p in (gw, api):
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()


if __name__ == "__main__":
    main()
