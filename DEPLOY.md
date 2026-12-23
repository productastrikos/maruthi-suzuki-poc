# DEPLOY – maruthi (Astrikos IEMS: two-post lifts + breakdown ticketing / AMC)

Follows `deployment_context.md` exactly: one frontend port, one public backend port,
two nginx blocks. The gateway simulator is a second backend process on an **internal**
port only (no subdomain, no nginx block).

## Process table

| Process | What it is | Port | Public URL | pm2 name |
|---|---|---|---|---|
| Frontend | Static SPA (`frontend/dist`) via `serve` | **3375** | https://maruthi.astrikos.xyz:8443 | `maruthi_3375` |
| Backend | FastAPI platform – REST API + `/docs` | **4375** | https://maruthi-api.astrikos.xyz:8443 | `maruthi_be_4375` |
| Gateway | Lift sensor gateways → posts to backend; status page | **4376** (127.0.0.1 only) | – (internal) | `maruthi_gw_4376` |

The phone app lives at **`/app/`** (e.g. https://maruthi.astrikos.xyz:8443/app/). It is the same page as the dashboard:
`src/main.tsx` opens the phone app when the address starts with `/app`, and assets are absolute (`/assets/…`), so
`serve -s` (or nginx `try_files … /index.html`) answering `/app/` with `index.html` is all it needs. There must be **no
`dist/app/` folder**: `serve` lists a real folder ("Files within dist/app/") instead of serving the app. The phone app's
manifest and service worker therefore sit at the top level (`/machine-care.webmanifest`, `/app-sw.js`), and the build fails
if `public/app/` comes back. `dist/serve.json` rewrites `/app` and `/app/**` to `index.html`, so the phone app works even if
`serve` was started without `-s` (pm2 can drop the flag; check with `pm2 describe maruthi_3375`, "script args"). After pulling: `cd frontend && npm run build && pm2 restart maruthi_3375`, then check
`curl -sk https://maruthi.astrikos.xyz:8443/app/ | head -3` shows `<!doctype html>` (not a file listing).

Port registry row (append to §6 of the context): `| maruthi | 3375 | 4375 (+4376 internal) | live |`

## Prerequisites on the server (once)

```bash
node -v && npm -v && pm2 -v          # Node 18+ and pm2
npm list -g serve || npm i -g serve  # static server used for the frontend
python3 --version                    # Python 3.10+  (Ubuntu: sudo apt install -y python3-venv)
```

## Deploy

```bash
git clone https://github.com/productastrikos/maruthi-suzuki-poc.git
cd maruthi-suzuki-poc

# ── Python env (once; the start scripts also create it automatically if missing) ──
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt

# ── Frontend (static SPA) ─────────────────────────────────────────
cd frontend
npm install && npm run build                       # → dist/  (uses .env.production)
pm2 start serve --name "maruthi_3375" -- ./dist -s -p 3375
cd ..

# ── Backend (API, single public port) ─────────────────────────────
PORT=4375 pm2 start start_backend.sh --name "maruthi_be_4375"

# ── Gateway process (internal, posts sensor data to the backend) ──
PORT=4376 pm2 start start_gateway.sh --name "maruthi_gw_4376"

pm2 save
```

Settings live in `.env.production` (root, backend + gateway) and `frontend/.env.production`
(dashboard). Nothing is hardcoded in source:

```
# frontend/.env.production
VITE_API_URL=https://maruthi-api.astrikos.xyz:8443
VITE_SOCKET_URL=https://maruthi-api.astrikos.xyz:8443

# .env.production (root)
BACKEND_PORT=4375
GATEWAY_PORT=4376
PLATFORM_URL=http://127.0.0.1:4375   # gateway → backend, same machine
```

The backend loads fresh demo history at start and re-anchors it daily at 03:00 IST
(`DAILY_RESET_HOUR`, `-1` to disable), so dates on the dashboard always look current.
Equipment registered in the dashboard, planned tasks, completed services and their uploaded documents survive the
reset. They live in `data/` (SQLite file plus `data/proofs/`), so back up that folder if the pilot data matters.

## nginx

`/etc/nginx/conf/astrikos.conf` — frontend:
```nginx
server {
    listen 8443 ssl;
    ssl_certificate     /etc/certs/astrikos.xyz/fullchain.pem;
    ssl_certificate_key /etc/certs/astrikos.xyz/privkey.pem;
    server_name maruthi.astrikos.xyz;
    location / {
        add_header 'Access-Control-Allow-Origin' '*' always;
        proxy_pass http://127.0.0.1:3375;
    }
}
```

`/etc/nginx/conf/astriverse.conf` — backend (the `map $http_upgrade $connection_upgrade {…}` is already at the top of this file):
```nginx
server {
    listen 8443 ssl;
    ssl_certificate     /etc/certs/astrikos.xyz/fullchain.pem;
    ssl_certificate_key /etc/certs/astrikos.xyz/privkey.pem;
    server_name maruthi-api.astrikos.xyz;
    location / {
        proxy_pass http://127.0.0.1:4375;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 7d;
        proxy_send_timeout 7d;
        proxy_read_timeout 7d;
        proxy_buffering off;
    }
}
```

Apply: `sudo nginx -t && sudo systemctl reload nginx`

## Cloudflare DNS
- `maruthi.astrikos.xyz` → **Orange** (proxied)
- `maruthi-api.astrikos.xyz` → **Gray** (DNS only)

## Verify

```bash
curl -k https://maruthi.astrikos.xyz:8443                    # SPA HTML
curl -k https://maruthi-api.astrikos.xyz:8443/               # {"service":"Astrikos IEMS platform API","status":"ok",...}
curl -k https://maruthi-api.astrikos.xyz:8443/api/health     # history_until + last_packet (gateways streaming)
curl -s http://127.0.0.1:4376                                # gateway status (on the server)
pm2 logs maruthi_be_4375 --lines 20
pm2 logs maruthi_gw_4376 --lines 20                          # "... gateways streaming live"
```

## Update / restart

```bash
git pull
cd frontend && npm install && npm run build && cd ..
pm2 restart maruthi_3375 maruthi_be_4375 maruthi_gw_4376
```

Restarting the backend reloads fresh demo history (dates re-anchored to now). Signed-in users must sign in again after a
restart or the 03:00 reset (sessions are part of the demo database). Users, approvals, the audit log, settings and
published master versions are kept across re-seeds.

No new Python packages are needed (Excel and PDF files are written with the standard library). `npm install` removes
Leaflet (the tile map is gone). The phone app's camera, QR scanning and "install" need the site on HTTPS.

**India map:** put the Survey of India outline at `frontend/public/maps/india_official.geojson` before building
(see `frontend/public/maps/README.md`). Without it the landing page shows a region grid instead of a map.
