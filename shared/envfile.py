"""Tiny .env loader (no dependency). Values already set in the environment win."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load_env(*names: str) -> None:
    for name in names:
        p = ROOT / name
        if not p.exists():
            continue
        for line in p.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k, v = k.strip(), v.split(" #", 1)[0].strip().strip('"').strip("'")
            os.environ.setdefault(k, v)


def env_int(name: str, default=None):
    v = os.environ.get(name)
    if v is None or v == "":
        if default is None:
            raise SystemExit(f"missing required setting {name} (see .env.production)")
        return default
    return int(v)
