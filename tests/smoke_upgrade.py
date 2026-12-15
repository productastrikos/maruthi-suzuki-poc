"""An older database (no planning tables, old service_log) must upgrade in place and re-seed without errors."""
import os
import sqlite3
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
tmp = tempfile.mkdtemp(prefix="iems-old-")
os.environ["DATA_DIR"] = tmp

old = sqlite3.connect(str(Path(tmp) / "saap_lifts.db"))
old.executescript("""
CREATE TABLE service_log (id INTEGER PRIMARY KEY AUTOINCREMENT, asset_id TEXT NOT NULL, ts REAL NOT NULL, kind TEXT NOT NULL,
  vendor_id TEXT, summary TEXT, cost REAL, ticket_id TEXT, contract_id TEXT);
INSERT INTO service_log(asset_id, ts, kind, summary) VALUES('EQ-01', 1.0, 'PM visit', 'old row');
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
""")
old.commit()
old.close()

from backend.db import Database  # noqa: E402

db = Database()
cols = {r["name"] for r in db.q("PRAGMA table_info(service_log)")}
assert {"uid", "plan_id", "done_by", "notes", "source"} <= cols, cols
assert db.one("SELECT source FROM service_log")["source"] == "seed", "old rows count as seed history"
tables = {r["name"] for r in db.q("SELECT name FROM sqlite_master WHERE type='table'")}
assert {"equipment_reg", "service_plans", "proofs"} <= tables
print("in-place upgrade OK:", sorted(cols))
db.conn.close()

from backend.seed import seed  # noqa: E402

seed(verbose=False)      # export_user_data must cope with the old shape (sqlite3.OperationalError -> None)
print("re-seed over an old database OK")
