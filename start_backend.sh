#!/usr/bin/env bash
# Platform API entry for pm2:  PORT=4375 pm2 start start_backend.sh --name "maruthi_be_4375"
set -e
cd "$(dirname "$0")"
PY=${PYTHON:-python3}
# one-time setup (guarded so the two pm2 processes never build the venv at the same time)
exec 9>.venv.lock
command -v flock >/dev/null && flock 9
if [ ! -x .venv/bin/python ] || ! .venv/bin/python -c "import fastapi, uvicorn, httpx" 2>/dev/null; then
  echo "[setup] creating Python virtualenv"
  "$PY" -m venv .venv
  .venv/bin/python -m pip install --upgrade pip >/dev/null
  .venv/bin/python -m pip install -r requirements.txt
fi
command -v flock >/dev/null && flock -u 9
exec .venv/bin/python -m backend.server
