"""Personal logins, roles, scope and the audit log (REQ031-033, NFR002-003).

Everything about signing in lives in this module so it can be swapped for MSIL's production "app sign-in mode" later:
  outlet staff ...... phone number + OTP (mocked: the code is always 123456)
  MSIL users ........ email + password
Sessions are opaque bearer tokens (only their SHA-256 is stored). Every API call is checked against the role's
permissions and the user's scope (all India, a regional office, a parent dealer or one outlet) on the server.
"""
import hashlib
import hmac
import json
import os
import re
import secrets
import time

from .db import Database

DEMO_OTP = "123456"
SESSION_TTL = 12 * 3600
DOWNLOAD_TTL = 600
PILOT_OUTLET = "S01-01"
SITE_NAME = os.environ.get("SITE_NAME", "Pilot workshop")      # one constant for the pilot site's name

ROLES = {
    "network_admin": {"label": "Network Admin (ND / NDNC)", "level": "MSIL"},
    "ho_viewer": {"label": "HO, DPM", "level": "MSIL"},
    "regional_viewer": {"label": "RO, RSM", "level": "MSIL"},
    "dealer_admin": {"label": "Dealer Admin", "level": "Dealer"},
    "workshop_manager": {"label": "Workshop Manager", "level": "Outlet"},
    "supervisor": {"label": "Supervisor", "level": "Outlet"},
    "technician": {"label": "Technician", "level": "Outlet"},
}
OUTLET_ROLES = ("workshop_manager", "supervisor", "technician")
VIEWERS = ("ho_viewer", "regional_viewer", "dealer_admin", "network_admin")

# what each role may do (the UI hides what a role cannot do; the server refuses it)
PERMS = {
    "master.edit": {"network_admin"},
    "audit.read": {"network_admin"},
    "machine.add": {"workshop_manager", "supervisor", "technician"},
    "machine.edit": {"workshop_manager", "supervisor"},
    "machine.deactivate": {"workshop_manager"},
    "machine.request_type": {"workshop_manager", "supervisor"},
    "plan.change": {"workshop_manager"},
    "plan.request": {"supervisor"},
    "work.do": {"workshop_manager", "supervisor", "technician"},
    "work.approve": {"workshop_manager", "supervisor"},
    "ticket.manage": {"workshop_manager", "supervisor"},
    "vendors.read": {"ho_viewer", "regional_viewer", "dealer_admin", "workshop_manager", "supervisor"},
    "vendors.write": {"workshop_manager"},
    "alerts": {"workshop_manager", "supervisor", "technician"},
    "settings.write": {"workshop_manager"},
    "reports": {"network_admin", "ho_viewer", "regional_viewer", "dealer_admin", "workshop_manager"},
    "network": {"network_admin", "ho_viewer", "regional_viewer", "dealer_admin"},
    "workshop.read": {"network_admin", "ho_viewer", "regional_viewer", "dealer_admin", "workshop_manager", "supervisor"},
    "floor": {"workshop_manager", "supervisor", "technician"},
    "docs.add": {"workshop_manager", "supervisor", "technician"},
    "users.invite": {"network_admin", "dealer_admin", "workshop_manager"},
}
INVITES = {"network_admin": list(ROLES), "dealer_admin": ["workshop_manager"],
           "workshop_manager": ["supervisor", "technician"]}

DEMO_USERS = [   # id, name shown, person, role, phone, email, scope type, scope ref, technician-register id, username
    ("U-ND", "Network Admin, ND", "ND network team", "network_admin", None, "nd.admin@msil.demo", "all", None, None, "nd.admin"),
    ("U-DPM", "DPM Service, HO", "DPM Service", "ho_viewer", None, "dpm.service@msil.demo", "all", None, None, "ho.dpm"),
    ("U-RSM", "RSM, RO Bengaluru South", "RSM Bengaluru South", "regional_viewer", None, "rsm.blr@msil.demo", "ro", "RO-BLR", None, "regional.head"),
    ("U-DA", "Dealer Admin, Dealer Group S-01", "Dealer Admin", "dealer_admin", "+919800000101", "dealer.s01@demo", "dealer", "S01", None, "dealer.admin"),
    ("U-WM", f"Works Manager, {SITE_NAME}", "Anil K", "workshop_manager", "+919800000102", None, "outlet", PILOT_OUTLET, "T-04", "works.manager"),
    ("U-SUP", f"Supervisor Vinod R, {SITE_NAME}", "Vinod R", "supervisor", "+919800000103", None, "outlet", PILOT_OUTLET, "T-03", "supervisor"),
    ("U-TECH", f"Technician Suresh M, {SITE_NAME}", "Suresh M", "technician", "+919800000104", None, "outlet", PILOT_OUTLET, "T-01", "technician"),
]
DEMO_PASSWORD = os.environ.get("DEMO_PASSWORD", "Astrikos2026")      # one demo password for every account (demo only)

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, person TEXT, role TEXT NOT NULL, phone TEXT, email TEXT, pw_hash TEXT, username TEXT,
    scope_type TEXT NOT NULL, scope_ref TEXT, tech_id TEXT, lang TEXT DEFAULT 'en', created_by TEXT, created_at REAL,
    active INTEGER NOT NULL DEFAULT 1, source TEXT DEFAULT 'seed'
);
CREATE TABLE IF NOT EXISTS auth_sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at REAL, expires_at REAL);
CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL NOT NULL, user_id TEXT, user_name TEXT, role TEXT,
    entity TEXT NOT NULL, entity_id TEXT, field TEXT, old_value TEXT, new_value TEXT, action TEXT
);
CREATE INDEX IF NOT EXISTS ix_audit_entity ON audit_log(entity, entity_id, ts);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT, updated_at REAL, updated_by TEXT);
"""


def _pw(password, salt=None):
    salt = salt or secrets.token_hex(8)
    h = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 60_000).hex()
    return f"{salt}${h}"


def _pw_ok(password, stored):
    try:
        salt, _ = stored.split("$", 1)
    except (AttributeError, ValueError):
        return False
    return hmac.compare_digest(_pw(password, salt), stored)


def _norm_phone(p):
    d = re.sub(r"\D", "", str(p or ""))
    if len(d) == 10:
        d = "91" + d
    return "+" + d if d else ""


def seed_users(db: Database, now):
    for uid, name, person, role, phone, email, st, sref, tech, username in DEMO_USERS:
        db.x("INSERT OR IGNORE INTO users(id, name, person, role, phone, email, pw_hash, username, scope_type, scope_ref, tech_id, created_by, "
             "created_at, source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?, 'seed')",
             (uid, name, person, role, phone, email, _pw(DEMO_PASSWORD), username, st, sref, tech, "Seed", now))


class Auth:
    def __init__(self, db: Database, outlet_lookup):
        self.db = db
        self.outlet = outlet_lookup          # code -> {"dealer": .., "ro": ..} for scope checks
        self._secret = (db.get_meta("auth_secret") or "").encode()
        if not self._secret:
            s = secrets.token_hex(16)
            db.set_meta("auth_secret", s)
            self._secret = s.encode()

    # ------------------------------------------------------------ sign in
    def _session(self, user, now=None):
        now = now or time.time()
        token = secrets.token_urlsafe(32)
        self.db.x("INSERT INTO auth_sessions(token_hash, user_id, created_at, expires_at) VALUES(?,?,?,?)",
                  (hashlib.sha256(token.encode()).hexdigest(), user["id"], now, now + SESSION_TTL))
        self.audit(user, "session", user["id"], action="signed in")
        return {"token": token, "user": self.public(user)}

    def request_otp(self, phone):
        u = self.db.one("SELECT * FROM users WHERE phone=? AND active=1", (_norm_phone(phone),))
        if not u:
            raise ValueError("This phone number is not registered. Ask your workshop manager to add you.")
        return {"sent": True, "demo_note": f"Demo: the code is always {DEMO_OTP}"}

    def verify_otp(self, phone, otp):
        u = self.db.one("SELECT * FROM users WHERE phone=? AND active=1", (_norm_phone(phone),))
        if not u or str(otp).strip() != DEMO_OTP:
            raise ValueError("Wrong code. Try again.")
        return self._session(u)

    def login_password(self, login, password):
        """Username or email + password."""
        v = str(login or "").strip().lower()
        u = self.db.one("SELECT * FROM users WHERE (lower(username)=? OR lower(email)=?) AND active=1", (v, v))
        if not u or not _pw_ok(str(password or ""), u["pw_hash"]):
            raise ValueError("Wrong username or password")
        return self._session(u)

    def demo_login(self, user_id):
        u = self.db.one("SELECT * FROM users WHERE id=? AND active=1 AND source='seed'", (user_id,))
        if not u:
            raise ValueError("unknown demo account")
        return self._session(u)

    def demo_accounts(self):
        rows = self.db.q("SELECT * FROM users WHERE source='seed' AND active=1")
        order = [d[0] for d in DEMO_USERS]
        rows.sort(key=lambda r: order.index(r["id"]) if r["id"] in order else 99)
        return [{**self.public(r), "login": r["email"] or r["phone"], "username": r.get("username"), "phone": r["phone"]} for r in rows]

    def logout(self, token):
        self.db.x("DELETE FROM auth_sessions WHERE token_hash=?", (hashlib.sha256(token.encode()).hexdigest(),))

    def user_for_token(self, token, now=None):
        if not token:
            return None
        now = now or time.time()
        if token.startswith("dl."):
            return self._download_user(token, now)
        s = self.db.one("SELECT * FROM auth_sessions WHERE token_hash=?", (hashlib.sha256(token.encode()).hexdigest(),))
        if not s or s["expires_at"] < now:
            return None
        return self.db.one("SELECT * FROM users WHERE id=? AND active=1", (s["user_id"],))

    # short-lived signed token for file / report links (a browser download cannot send the Authorization header)
    def download_token(self, user, now=None):
        exp = int((now or time.time()) + DOWNLOAD_TTL)
        msg = f"{user['id']}.{exp}"
        sig = hmac.new(self._secret, msg.encode(), hashlib.sha256).hexdigest()[:32]
        return {"token": f"dl.{msg}.{sig}", "expires_at": exp}

    def _download_user(self, token, now):
        try:
            _, uid, exp, sig = token.split(".")
        except ValueError:
            return None
        good = hmac.new(self._secret, f"{uid}.{exp}".encode(), hashlib.sha256).hexdigest()[:32]
        if not hmac.compare_digest(good, sig) or int(exp) < now:
            return None
        return self.db.one("SELECT * FROM users WHERE id=? AND active=1", (uid,))

    def set_lang(self, user, lang):
        if lang not in ("en", "hi", "kn"):
            raise ValueError("language must be en, hi or kn")
        self.db.x("UPDATE users SET lang=? WHERE id=?", (lang, user["id"]))
        return self.public({**user, "lang": lang})

    # ------------------------------------------------------------ roles and scope
    @staticmethod
    def can(user, perm):
        return bool(user) and user["role"] in PERMS.get(perm, set())

    def sees_outlet(self, user, code):
        if not user:
            return False
        st, ref = user["scope_type"], user["scope_ref"]
        if st == "all":
            return True
        o = self.outlet(code) or {}
        if st == "ro":
            return o.get("ro") == ref
        if st == "dealer":
            return o.get("dealer") == ref
        return code == ref

    def public(self, u):
        return {"id": u["id"], "name": u["name"], "person": u.get("person"), "role": u["role"],
                "role_label": ROLES.get(u["role"], {}).get("label", u["role"]), "scope_type": u["scope_type"],
                "scope_ref": u["scope_ref"], "outlet": u["scope_ref"] if u["scope_type"] == "outlet" else None,
                "tech_id": u.get("tech_id"), "lang": u.get("lang") or "en",
                "perms": sorted(p for p, roles in PERMS.items() if u["role"] in roles),
                "invites": INVITES.get(u["role"], []), "site_name": SITE_NAME, "username": u.get("username")}

    # ------------------------------------------------------------ users (invite)
    def users(self, user):
        rows = self.db.q("SELECT * FROM users WHERE active=1 ORDER BY role, name")
        return [self.public(r) for r in rows if user["role"] == "network_admin" or
                (r["scope_type"] == "outlet" and self.sees_outlet(user, r["scope_ref"]))]

    def invite(self, user, body, now=None):
        now = now or time.time()
        role = body.get("role")
        if role not in INVITES.get(user["role"], []):
            raise PermissionError("You cannot invite this role")
        name = str(body.get("name") or "").strip()
        if not name or len(name) > 80:
            raise ValueError("name is required")
        phone = _norm_phone(body.get("phone"))
        email = str(body.get("email") or "").strip() or None
        if role in OUTLET_ROLES + ("dealer_admin",) and len(phone) < 12:
            raise ValueError("a 10-digit mobile number is required")
        if phone and self.db.one("SELECT id FROM users WHERE phone=?", (phone,)):
            raise ValueError("this mobile number already has an account")
        if role in OUTLET_ROLES:
            st, sref = "outlet", user["scope_ref"] if user["scope_type"] == "outlet" else body.get("outlet") or PILOT_OUTLET
        elif role == "dealer_admin":
            st, sref = "dealer", body.get("dealer") or "S01"
        elif role == "regional_viewer":
            st, sref = "ro", body.get("ro") or "RO-BLR"
        else:
            st, sref = "all", None
        uid = "U-" + secrets.token_hex(3).upper()
        username = re.sub(r"[^a-z0-9]+", ".", name.lower()).strip(".")[:24] or uid.lower()
        if self.db.one("SELECT id FROM users WHERE username=?", (username,)):
            username = f"{username}.{uid[-3:].lower()}"
        self.db.x("INSERT INTO users(id, name, person, role, phone, email, pw_hash, username, scope_type, scope_ref, created_by, created_at, "
                  "source) VALUES(?,?,?,?,?,?,?,?,?,?,?,?, 'user')",
                  (uid, name, name, role, phone or None, email, _pw(DEMO_PASSWORD), username, st, sref, user["id"], now))
        self.audit(user, "user", uid, "role", None, role, action="invited")
        return self.public(self.db.one("SELECT * FROM users WHERE id=?", (uid,)))

    # ------------------------------------------------------------ audit log
    def audit(self, user, entity, entity_id, field=None, old=None, new=None, action=None, now=None):
        def s(v):
            if v is None:
                return None
            return v if isinstance(v, str) else json.dumps(v, ensure_ascii=False, default=str)
        self.db.x("INSERT INTO audit_log(ts, user_id, user_name, role, entity, entity_id, field, old_value, new_value, action) "
                  "VALUES(?,?,?,?,?,?,?,?,?,?)",
                  (now or time.time(), (user or {}).get("id"), (user or {}).get("name") or "System", (user or {}).get("role"),
                   entity, entity_id, field, s(old), s(new), action))

    def audit_changes(self, user, entity, entity_id, before, after, action="edited", now=None):
        for k in sorted(set(before) | set(after)):
            if (before or {}).get(k) != (after or {}).get(k):
                self.audit(user, entity, entity_id, k, (before or {}).get(k), (after or {}).get(k), action, now)

    def audit_rows(self, entity=None, entity_id=None, limit=500):
        sql, p = "SELECT * FROM audit_log WHERE 1=1", []
        if entity:
            sql += " AND entity=?"
            p.append(entity)
        if entity_id:
            sql += " AND entity_id=?"
            p.append(entity_id)
        sql += " ORDER BY ts DESC, id DESC LIMIT ?"
        p.append(limit)
        return self.db.q(sql, p)


# ------------------------------------------------------------ settings (alert triggers, depreciation, AMC price ...)
DEFAULT_SETTINGS = {
    "late_escalate_days": 3, "approval_wait_h": 24, "renewal_days": [90, 60, 30], "warranty_days": [90, 30],
    "depreciation_method": "Straight-line", "useful_life_years": 15, "residual_pct": 5, "typical_amc_price": 20000,
    "due_ack_by_due_date": True,
}


def get_settings(db):
    out = dict(DEFAULT_SETTINGS)
    for r in db.q("SELECT key, value FROM settings"):
        try:
            out[r["key"]] = json.loads(r["value"])
        except (TypeError, ValueError):
            pass
    return out


def put_settings(db, auth, user, body, now=None):
    now = now or time.time()
    cur = get_settings(db)
    rules = {"late_escalate_days": (1, 60), "approval_wait_h": (1, 240), "useful_life_years": (1, 40), "residual_pct": (0, 50),
             "typical_amc_price": (0, 10_000_000)}
    for k, v in body.items():
        if k in rules:
            try:
                n = float(v)
            except (TypeError, ValueError):
                raise ValueError(f"{k} must be a number")
            lo, hi = rules[k]
            if not lo <= n <= hi:
                raise ValueError(f"{k} must be between {lo} and {hi}")
            v = int(n) if n == int(n) else n
        elif k == "depreciation_method":
            if v not in ("Straight-line", "Written-down value"):
                raise ValueError("method must be Straight-line or Written-down value")
        elif k in ("renewal_days", "warranty_days"):
            if not isinstance(v, list) or not all(isinstance(x, (int, float)) and 0 < x <= 365 for x in v):
                raise ValueError(f"{k} must be a list of days")
        else:
            continue
        if cur.get(k) != v:
            db.x("INSERT OR REPLACE INTO settings(key, value, updated_at, updated_by) VALUES(?,?,?,?)", (k, json.dumps(v), now, user["id"]))
            auth.audit(user, "settings", k, k, cur.get(k), v, "changed", now)
    return get_settings(db)
