"""Production entry for the platform API (pm2: <poc>_be_<bport>).

    PORT=4375 pm2 start start_backend.sh --name "maruthi_be_4375"

Reads PORT (required) and optional HOST, SEED_ON_START, DAILY_RESET_HOUR from the
environment / .env.production. Loads fresh demo history on start so dates stay current.
"""
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from shared.envfile import env_int, load_env  # noqa: E402

load_env(".env.local", ".env.production")


def main():
    port = env_int("PORT", env_int("BACKEND_PORT"))
    host = os.environ.get("HOST", "127.0.0.1")
    if os.environ.get("SEED_ON_START", "1") != "0":
        from backend.seed import seed
        seed()
    import uvicorn
    uvicorn.run("backend.app:app", host=host, port=port, log_level=os.environ.get("LOG_LEVEL", "warning"),
                proxy_headers=True, forwarded_allow_ips="*")


if __name__ == "__main__":
    main()
