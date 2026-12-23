"""Schema, seeding and re-seed carry-over for logins, audit, master lists and approvals."""
import sqlite3

from .auth import SCHEMA as AUTH_SCHEMA, seed_users
from .masters import SCHEMA as MASTER_SCHEMA, seed_masters
from .workflow import WO_SCHEMA, plan_meta

COLUMNS = (("audit_log", (("source", "TEXT"),)), ("proofs", (("captured_in_app", "INTEGER"), ("valid_until", "REAL"))), ("users", (("username", "TEXT"),)),
           ("service_plans", (("task_type", "TEXT"), ("evidence", "TEXT"))))


def ensure_schema(db):
    db.conn.executescript(AUTH_SCHEMA + MASTER_SCHEMA + WO_SCHEMA)
    for table, cols in COLUMNS:
        have = {r["name"] for r in db.q(f"PRAGMA table_info({table})")}
        for col, ddl in cols:
            if col not in have:
                db.x(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")


def seed_governance(db, now):
    ensure_schema(db)
    seed_users(db, now)
    seed_masters(db, now)
    fill_plan_meta(db)


def fill_plan_meta(db):
    for p in db.q("SELECT id, task, vendor_id FROM service_plans WHERE task_type IS NULL OR evidence IS NULL"):
        tt, ev = plan_meta(p["task"], p["vendor_id"])
        db.x("UPDATE service_plans SET task_type=?, evidence=? WHERE id=?", (tt, ev, p["id"]))


# ---------------------------------------------------------------- kept across demo re-seeds
VERSIONED = ("outlet_formats", "bay_types", "machine_types", "task_templates", "applicability", "outlets")
EXPORT = {
    "users": "SELECT * FROM users WHERE source='user'",
    # people's actions are kept; the seeded storyline and system (IoT) entries are written fresh by every re-seed
    "audit_log": "SELECT * FROM audit_log WHERE COALESCE(source, '') NOT IN ('story', 'system')",
    "settings": "SELECT * FROM settings",
    "work_orders": "SELECT * FROM work_orders",
    "alert_acks": "SELECT * FROM alert_acks",
    "escalation_actions": "SELECT * FROM escalation_actions",
    "type_requests": "SELECT * FROM type_requests",
    "bays": "SELECT * FROM bays WHERE source='user'",
    "master_versions": "SELECT * FROM master_versions WHERE source='user'",
    "work_proofs": "SELECT * FROM proofs WHERE ref_kind='work'",
    **{t: f"SELECT * FROM {t} WHERE version_id > 1" for t in VERSIONED},
}


def export(conn: sqlite3.Connection):
    out = {}
    for name, sql in EXPORT.items():
        try:
            out[name] = [dict(r) for r in conn.execute(sql).fetchall()]
        except sqlite3.Error:
            out[name] = []
    return out


def import_(db, data):
    if not data:
        return
    tickets = {r["id"] for r in db.q("SELECT id FROM tickets")}
    for name, rows in data.items():
        table = "proofs" if name == "work_proofs" else name
        for r in rows:
            if table == "work_orders" and r.get("ticket_id") and r["ticket_id"] not in tickets:
                continue      # the repair ticket it belonged to was part of the old demo history
            if table == "audit_log":
                r = {k: v for k, v in r.items() if k != "id"}
            cols = ", ".join(r)
            try:
                db.x(f"INSERT OR REPLACE INTO {table}({cols}) VALUES({', '.join('?' * len(r))})", tuple(r.values()))
            except sqlite3.Error:
                pass
