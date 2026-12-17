# Astrikos IEMS: two-post lift monitoring and maintenance demo

This demo has two parts:

1. **Workshop maintenance (software only).** Equipment register, maintenance due, reminders, breakdown tickets, AMC and
   vendor SLA, maintenance completion with documents, and the technicians' shop-floor screens. It covers the workshop machinery
   only (no office or utility equipment): 2 electro-mechanical (screw-drive) two-post lifts, GF-L01 and GF-L02, and
   8 workshop machines.
2. **Two-post lift monitoring (IoT) – proposed.** Sensor kit, gateways and lift analytics. The backend and gateway
   simulator still run, but these screens are hidden in the dashboard (see below).

## Sign in, roles and what each one sees (17 Dec changes)

Everyone signs in personally (no shared accounts, no "Signed in as" dropdown). Sign-in lives in `backend/auth.py` and
`frontend/src/auth.ts` so it can be swapped for MSIL's production sign-in later.

Three ways in on the sign-in screen:

* **Single sign-on (demo):** one tile per role, one click (in production this becomes MSIL's own sign-in).
* **Username & password:** every demo account uses the password **Astrikos2026** (set `DEMO_PASSWORD` to change it).
* **Mobile OTP** for workshop staff: the code is always **123456** in the demo.

| Role | Username | Mobile (OTP) | Opens |
|---|---|---|---|
| Network Admin, ND | `nd.admin` | – | Network dashboard, Master lists, Audit log, Users |
| HO, DPM | `ho.dpm` | – | Network dashboard, all India (read-only) |
| RO, RSM (regional head) | `regional.head` | – | Network dashboard, RO Bengaluru only |
| Dealer Admin, Dealer Group S-01 | `dealer.admin` | 98000 00101 | Dealer dashboard, own 15 outlets |
| Works Manager, Pilot workshop | `works.manager` | 98000 00102 | Workshop dashboard (phone view on a phone) |
| Supervisor Vinod R | `supervisor` | 98000 00103 | Phone app with approvals, link to the dashboard |
| Technician Suresh M | `technician` | 98000 00104 | Phone app only |

On a desktop browser the phone app is shown inside a phone frame; on a real phone it fills the screen.

Every API call is checked on the server against the role's permissions and the user's scope (all India, an RO, a parent
dealer or one outlet): see `RULES` in `backend/app.py` and `PERMS` in `backend/auth.py`. The **audit log** records who
changed what (old and new value) for master uploads, machines, plans and date changes, evidence, send for approval,
approve and send back. Machine pages have an *Activity history* tab; the Network Admin has an *Audit log* page.

**Approval before closing.** Work done (planned job or repair) is *sent for approval*; a different person approves it
(*OK, close it*) or sends it back with a reason. Nobody can approve their own work. Repairs and anything with a bill or
certificate go to the workshop manager; small in-house jobs can be approved by the supervisor. A machine's "not
working" time stops at the fix time the technician records; waiting for approval is counted separately. Alerts clear only
after approval. Evidence is mandatory: a **bill** for paid or outside-company work, a **certificate** with its
valid-until date for calibration / inspection certificates, otherwise a **photo taken in the app + the checklist**.

**Alerts** go only to outlet users and show the owner, the state (Sent → Seen "OK, I will do it" → Done) and who they go
to next if ignored. Trigger times are in *Settings* (workshop manager).

**Master lists** (Network Admin): machine types, maintenance tasks, outlet formats, bay types, outlets, versions and
requests. Download the template (.xlsx), fill it, upload it: row-level errors, then a preview (added / changed / retired),
then *Publish* creates a new version. *Add machine* offers only the types allowed for the outlet's format; workshops can
ask for a new type. Duplicate make + serial is blocked. Machines are deactivated with a reason, never deleted.

**Landing page and GIS map.** HO / RO / dealer users land on *Machine health across the network* (scope-filtered). The
map is drawn as SVG from `frontend/public/maps/india_official.geojson`: India's official outline (as per the Survey of
India, with Jammu & Kashmir and Ladakh in full) and its 36 states and UTs, from DataMeet (see
`frontend/public/maps/README.md` for source, licence and checks). Zoom, pan, click a state to zoom to it, layer toggles,
hover details. No tile layer, no world boundary data. Have the map checked against the Survey of India political map
before it is shown to MSIL. Benefits figures come from `config/benefits.json` and
are labelled *Estimate*.

**Phone view (shop floor).** `#/floor`: Home with four big buttons (Machine not working, Work done, My jobs, Scan
sticker), a bottom bar, a language switch (EN / हिं / ಕನ್ನಡ, remembered per user), Help on every screen, a summary
before sending, in-app camera photos (gallery photos are refused as evidence), hold-to-record voice notes, QR scanning
with the browser camera (BarcodeDetector; pick-list fallback). Installable as a PWA ("Machine Care"); camera, scanning
and install need HTTPS (or localhost). Hindi and Kannada strings are in `frontend/src/i18n/hi.ts` / `kn.ts`
(**TODO: native speaker review**).

**Reports & budget.** Overview report and machine report as Excel or PDF (scope-filtered), and planned vs actual
maintenance cost by quarter (April to March). Machine pages show purchase cost, current value (straight-line, 15 years,
5% residual by default, shown as an assumption), warranty and an *AMC suggested* flag.

Backend checks: `tests/smoke_governance.py` (roles, scope, approvals, alerts, masters, reports) and
`tests/smoke_workflow.py`.

## Deploy on the server

See **[DEPLOY.md](DEPLOY.md)** – pm2 + nginx per `deployment_context.md`:
frontend `3375` (maruthi.astrikos.xyz), backend `4375` (maruthi-api.astrikos.xyz),
gateway process `4376` (internal only).

## Run it on a laptop (Windows)

```powershell
.\start.ps1
```

This builds the dashboard in local mode, starts the backend (which also serves the dashboard)
and the gateway process, waits until the gateways are streaming, and opens the browser on the
backend port from `.env.production`. The API reference is at `/docs`.

Each start reloads the history relative to the current time, so dates and clocks always look
current. To keep the existing data instead, run `.\start.ps1 --keep`.

## What runs

| Process | Entry | What it does |
|---|---|---|
| Frontend | `frontend/` (React + Vite → `dist/`) | Dashboard. Calls the backend at `VITE_API_URL`. |
| Backend | `start_backend.sh` → `backend/server.py` (FastAPI) | Receives sensor payloads on per-sensor APIs, works out lift cycles, runs alert rules, handles tickets, AMC and vendors. Reads `PORT`. |
| Gateway | `start_gateway.sh` → `simulator/gateway.py` | One edge gateway per lift. Sends an HTTP POST for every sensor reading to `PLATFORM_URL`, e.g. `POST /api/v1/telemetry/energy-meter`. Reads `PORT` for its local status page. |

The gateway process only talks HTTP, so it can run on another machine by pointing `PLATFORM_URL`
at the platform. A real gateway would use the same endpoints and payloads.

## Demo data

Kept deliberately calm so every figure can be explained: no overdue maintenance, no equipment down, one open
breakdown on the tyre changer (waiting for a seal kit ordered on a PO), lift GF-L02 down after a motor overload trip,
two maintenance tasks due in the next days and one AMC renewal coming up. Lift history: four repairs on the two lifts over the last six months (drive belt, contactor,
arm lock, limit switch).

## Workshop maintenance

**Wording.** Equipment work is called *maintenance* everywhere ("service" in a dealer workshop means servicing
customers' cars; proper names such as Service on Wheels stay). Shop-floor screens (technician) use plain words from
`frontend/src/i18n/en.ts`: *Machine*, *Add machine*, *QR sticker*, *Work done*, *Late*, *Due in N days*, *Bill*,
*Outside company*, *Not working*, *Calibration (accuracy check)*. Hindi (`hi.ts`) and Kannada (`kn.ts`) use the same
keys and fall back to English until they are filled in.

**Data labels.** Every KPI card, chart and map, and the top bar of every page, carries a data-source badge: *Demo data*
(seeded or simulated), *Replayed* (recorded data played back) or *Live*. Everything in this build is demo data, including
the lift readings from the simulator and the dealer network on the map.

Dealer onboarding and email / WhatsApp delivery of reminders are tagged **Proposed**. IoT sensor monitoring (the lift
drill-down, lift sensor alerts and the Sensors & APIs page) is hidden.

| Page | What it does |
|---|---|
| **Equipment register** (`#/equipment`) | Every machine in the workshop (10 items: 2 two-post lifts, 8 workshop machines). The **Running** card counts units (18), not item types. **Register equipment** opens a wizard (type → details → maintenance plan) and generates a QR tag. **Edit** updates an existing item; **Remove** retires it (history is kept). |
| **Maintenance due & planning** (`#/planning`) | Planned tasks per equipment with next due date, schedule and calendar views, add / edit / reschedule, and the AMC and calibration renewal tracker. |
| **Alerts & reminders** (`#/alerts`) | Maintenance-due reminders (N days before, then overdue notice, then escalation after 7 days), 90/60/30-day contract reminders and open breakdowns. |
| **Maintenance completion** (`#/service`) | **Mark done** on a due task, or **Resolve** a breakdown ticket. Documents (invoice, delivery challan, PO, maintenance report, photo; PDF, PNG, JPG, WebP, up to 6 MB) can be attached but are optional. The **Documents** tab lists every document on file, including challans and POs uploaded from the shop floor. |

| **Lift monitoring** (`#/monitoring`) | The two two-post lifts: status (in use, idle, down), supply voltage, motor current, power, power factor, arm locks and phase monitor from each lift's energy meter and sensors; motor energy today and this month with cost, energy per cycle against normal, and a 14-day energy chart. GF-L02 is shown down (motor overload trip on a low R-phase supply), with a table of the data behind that status. |

The older detailed lift drill-down, lift sensor alerts and Sensors & APIs page are hidden for now. Build with
`VITE_SHOW_IOT=1` to show them again. Switch role (HO, RO, dealer, workshop, technician) with the **Demo role switcher** in the top bar. The technician only
gets the shop-floor screens (no vendor contracts, SLA scorecards or contract renewals); this is a screen-level hide until
personal logins and server-side scope arrive.

Also in the maintenance module:

- **Breakdown Tickets:** priority, impact, assignee (in-house or vendor), response and fix SLA timers, escalation, activity log, contact vendor, and status flow (assigned → on site → waiting for parts → resolved → closed).
- **QR report** (`#/report/EQ-06`): a 3-tap mobile screen that raises a ticket and auto-assigns the AMC vendor.
- **Vendors & SLA:** 3 dummy vendors plus the in-house team, with response and fix SLA scorecards over 180 days.
- **Shop-floor screens** (`#/floor`, technician): today's jobs, machine list, add machine, work done, **upload documents** (delivery challans, purchase orders, bills, by camera or file) and machine not working. Old `#/tablet` links redirect here.

Equipment you register, edits, planned tasks, completed maintenance and uploaded documents are **kept across the demo re-seeds**
(restart or the daily reset). Documents are stored in `data/proofs/`. Only the generated demo history is reloaded.
The first records shown (a few invoices, a challan, a PO and maintenance reports) are labelled sample documents.

Checks for this flow (use a throw-away data folder, nothing in `data/` is touched):

```powershell
.\.venv\Scripts\python.exe tests\smoke_workflow.py
.\.venv\Scripts\python.exe tests\smoke_upgrade.py
```

Vendors, contact people and phone numbers are fictitious. Phone numbers are shown masked.

## Settings

The settings are in `shared/registry.py`:

- Working hours
- Revenue per bay-hour (₹2,000)
- Lifts, equipment, vendors and technicians
- Uncommissioned sensors

The field conditions for each lift are in `simulator/lift_agent.py`.

## Rebuilding the dashboard after UI changes

```powershell
cd frontend; npm run build
```
