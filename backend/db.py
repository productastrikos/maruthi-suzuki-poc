import json
import os
import sqlite3
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
_data_dir = Path(os.environ.get("DATA_DIR") or (ROOT / "data"))
DB_PATH = (_data_dir if _data_dir.is_absolute() else ROOT / _data_dir) / "saap_lifts.db"

SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lift_id TEXT NOT NULL,
    start_ts REAL NOT NULL,
    end_ts REAL NOT NULL,
    raise_s REAL,
    rise_speed_mms REAL,
    full_rise_s REAL,
    max_height_mm REAL,
    motor_run_s REAL,
    energy_kwh REAL,
    peak_current_a REAL,
    raise_pressure_bar REAL,
    est_load_kg REAL,
    lock_engaged INTEGER,
    column_gap_mm REAL,
    raise_current_a REAL,      -- median motor current while raising (baseline for the current-creep rule)
    startup_s REAL,            -- time the start-up current takes to settle (belt / chain tension)
    vib_rms_g REAL,            -- lead-screw vibration RMS while moving (max of the two columns)
    vib_hf_g REAL,             -- high-frequency band 2-10 kHz (friction / pitting)
    noise_peaks INTEGER,       -- friction noise spikes during the cycle
    sync_max_mm REAL,          -- largest left vs right carriage height differential
    motor_temp_max_c REAL,
    nut_gap_l_mm REAL,         -- load-nut / safety-nut gap at the resting height
    nut_gap_r_mm REAL,
    loaded_s REAL,             -- motor runtime lifting / holding a vehicle
    unloaded_s REAL,           -- motor runtime with low torque (lowering, empty moves)
    latch_checks INTEGER,      -- resting heights in this cycle
    latch_ok INTEGER           -- resting heights where both safety latches were confirmed engaged
);
CREATE INDEX IF NOT EXISTS ix_sessions_lift_ts ON sessions(lift_id, start_ts);
CREATE INDEX IF NOT EXISTS ix_sessions_ts ON sessions(start_ts);

CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    asset_id TEXT NOT NULL,
    asset_kind TEXT NOT NULL,
    opened_at REAL NOT NULL,
    closed_at REAL,
    status TEXT NOT NULL,
    source TEXT NOT NULL,
    priority TEXT NOT NULL,
    impact TEXT NOT NULL,
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    root_cause TEXT,
    evidence TEXT,
    action_taken TEXT,
    parts TEXT,
    cost REAL,
    assignee_id TEXT,
    reported_by TEXT,
    first_warning_at REAL,
    responded_at REAL,
    resolved_at REAL,
    escalated_at REAL,
    stop_use INTEGER DEFAULT 0      -- a lift problem that always means "Stop using"
);
CREATE INDEX IF NOT EXISTS ix_tickets_asset ON tickets(asset_id, opened_at);

CREATE TABLE IF NOT EXISTS ticket_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id TEXT NOT NULL,
    ts REAL NOT NULL,
    kind TEXT NOT NULL,
    text TEXT NOT NULL,
    actor TEXT
);
CREATE INDEX IF NOT EXISTS ix_tev ON ticket_events(ticket_id, ts);

CREATE TABLE IF NOT EXISTS contracts (
    id TEXT PRIMARY KEY,
    asset_id TEXT NOT NULL,
    vendor_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    coverage TEXT,
    start_ts REAL NOT NULL,
    end_ts REAL NOT NULL,
    value REAL,
    visits_per_year INTEGER,
    status TEXT NOT NULL,
    renewed_on REAL,
    notes TEXT
);
CREATE INDEX IF NOT EXISTS ix_contracts_asset ON contracts(asset_id, start_ts);

CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contract_id TEXT NOT NULL,
    stage TEXT NOT NULL,
    sent_at REAL NOT NULL,
    channel TEXT,
    recipient TEXT
);

CREATE TABLE IF NOT EXISTS service_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id TEXT NOT NULL,
    ts REAL NOT NULL,
    kind TEXT NOT NULL,
    vendor_id TEXT,
    summary TEXT,
    cost REAL,
    ticket_id TEXT,
    contract_id TEXT,
    uid TEXT,
    plan_id TEXT,
    done_by TEXT,
    notes TEXT,
    source TEXT DEFAULT 'seed'
);
CREATE INDEX IF NOT EXISTS ix_service_asset ON service_log(asset_id, ts);

-- Equipment registered or edited in the dashboard (kept across demo re-seeds, see planner.py)
CREATE TABLE IF NOT EXISTS equipment_reg (
    id TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    data TEXT NOT NULL,
    created_at REAL,
    updated_at REAL
);

-- Planned maintenance tasks per equipment; the next due date follows the last completed service
CREATE TABLE IF NOT EXISTS service_plans (
    id TEXT PRIMARY KEY,
    asset_id TEXT NOT NULL,
    task TEXT NOT NULL,
    every_days INTEGER NOT NULL,
    remind_days INTEGER NOT NULL DEFAULT 7,
    first_due REAL NOT NULL,
    due_override REAL,
    vendor_id TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    source TEXT NOT NULL DEFAULT 'seed',
    created_at REAL
);
CREATE INDEX IF NOT EXISTS ix_plans_asset ON service_plans(asset_id);

-- Documents (invoices, delivery challans, purchase orders, service reports, photos, certificates).
-- ref_kind: 'service' (a completed service), 'ticket' (a repair) or 'asset' (filed against an equipment, e.g. from the shop-floor screens)
CREATE TABLE IF NOT EXISTS proofs (
    id TEXT PRIMARY KEY,
    ref_kind TEXT NOT NULL,
    ref_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    filename TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    path TEXT NOT NULL,
    uploaded_at REAL NOT NULL,
    uploaded_by TEXT,
    ref_no TEXT,
    note TEXT,
    doc_date REAL
);
CREATE INDEX IF NOT EXISTS ix_proofs_ref ON proofs(ref_kind, ref_id);

CREATE TABLE IF NOT EXISTS alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lift_id TEXT NOT NULL,
    ts REAL NOT NULL,
    severity TEXT NOT NULL,
    type TEXT NOT NULL,
    source TEXT NOT NULL,
    title TEXT NOT NULL,
    detail TEXT,
    status TEXT NOT NULL,
    ticket_id TEXT,
    cleared_at REAL
);
CREATE INDEX IF NOT EXISTS ix_alerts_lift ON alerts(lift_id, ts);
CREATE INDEX IF NOT EXISTS ix_alerts_status ON alerts(status);

-- Edge rules fired on the lift gateway (buzzer / Stop-using alarm), recorded as the gateway reports them
CREATE TABLE IF NOT EXISTS lift_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lift_id TEXT NOT NULL,
    ts REAL NOT NULL,
    kind TEXT NOT NULL,
    rule TEXT NOT NULL,
    value REAL,
    limit_value REAL,
    detail TEXT
);
CREATE INDEX IF NOT EXISTS ix_lift_events ON lift_events(lift_id, ts);

CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT
);
"""


class Database:
    def __init__(self, path: Path = DB_PATH):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path = path
        self.conn = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=NORMAL")
        self.conn.executescript(SCHEMA)
        self.lock = threading.RLock()
        self._migrate()

    def _migrate(self):
        """Databases created by older versions lack a few columns."""
        for table, cols in (("service_log", (("uid", "TEXT"), ("plan_id", "TEXT"), ("done_by", "TEXT"), ("notes", "TEXT"),
                                             ("source", "TEXT DEFAULT 'seed'"))),
                            ("proofs", (("ref_no", "TEXT"), ("note", "TEXT"), ("doc_date", "REAL"))),
                            ("tickets", (("stop_use", "INTEGER DEFAULT 0"),)),
                            ("service_plans", (("owner_id", "TEXT"),)),
                            ("sessions", (("raise_current_a", "REAL"), ("startup_s", "REAL"), ("vib_rms_g", "REAL"),
                                          ("vib_hf_g", "REAL"), ("noise_peaks", "INTEGER"), ("sync_max_mm", "REAL"),
                                          ("motor_temp_max_c", "REAL"), ("nut_gap_l_mm", "REAL"), ("nut_gap_r_mm", "REAL"),
                                          ("loaded_s", "REAL"), ("unloaded_s", "REAL"), ("latch_checks", "INTEGER"),
                                          ("latch_ok", "INTEGER")))):
            have = {r["name"] for r in self.q(f"PRAGMA table_info({table})")}
            for col, ddl in cols:
                if col not in have:
                    self.x(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")
        # equipment work is "maintenance" (in a dealer workshop "service" means servicing customers' cars)
        for old, new in (("Planned service", "Planned maintenance"), ("Other service", "Other maintenance")):
            self.x("UPDATE service_log SET kind=? WHERE kind=?", (new, old))
        from .governance import ensure_schema          # logins, audit, master lists, approvals (imported late: no cycle)
        ensure_schema(self)

    def q(self, sql, params=()):
        with self.lock:
            return [dict(r) for r in self.conn.execute(sql, params).fetchall()]

    def one(self, sql, params=()):
        with self.lock:
            r = self.conn.execute(sql, params).fetchone()
            return dict(r) if r else None

    def x(self, sql, params=()):
        with self.lock:
            cur = self.conn.execute(sql, params)
            return cur.lastrowid

    def many(self, sql, rows):
        with self.lock:
            self.conn.execute("BEGIN")
            self.conn.executemany(sql, rows)
            self.conn.execute("COMMIT")

    def get_meta(self, key, default=None):
        r = self.one("SELECT value FROM meta WHERE key=?", (key,))
        return json.loads(r["value"]) if r else default

    def set_meta(self, key, value):
        self.x("INSERT OR REPLACE INTO meta(key, value) VALUES(?, ?)", (key, json.dumps(value)))
