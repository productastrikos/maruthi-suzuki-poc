# Astrikos IEMS: two-post lift monitoring and maintenance demo

This demo has two parts:

1. **Workshop maintenance (software only).** Equipment register, maintenance due, reminders, breakdown tickets, AMC and
   vendor SLA, maintenance completion with documents, and the technicians' shop-floor screens. It covers the workshop machinery
   only (no office or utility equipment): 2 electro-mechanical (screw-drive) two-post lifts, GF-L01 and GF-L02, and
   8 workshop machines.
2. **Two-post lift monitoring (IoT), per the SME's sensor plan.** Load & safety nuts, drive motors, lead screws & bearings,
   carriage synchronisation, usage & duty cycle and safety latches: sensors, gateway edge rules, cloud predictive rules, a
   0-100 health score with reasons, and the maintenance it drives (see *Two-post lift monitoring* below).

## Sign in, roles and what each one sees (17 Dec changes)

Everyone signs in personally (no shared accounts, no "Signed in as" dropdown). Sign-in lives in `backend/auth.py` and
`frontend/src/auth.ts` so it can be swapped for MSIL's production sign-in later.

On the sign-in screen: a disabled **Sign in with MSIL account (SSO)** button marked *to be connected*, then two demo switches:

* **Demo accounts:** click it and a drill-down of all seven roles opens; click a role to sign in with that role's own view.
* **Username & password:** the username is the **role name** shown under demo accounts (`Network Admin`, `HO Viewer`,
  `Regional Viewer`, `Dealer Admin`, `Workshop Manager`, `Supervisor`, `Technician`; case and spaces don't matter) and every
  role uses the password **Astrikos2026** (set `DEMO_PASSWORD` to change it). The old usernames (`nd.admin`, …) still work.

| Role (username) | Person · scope | Opens |
|---|---|---|
| Network Admin | ND network team · all India | Network dashboard, Master lists, Audit log, Users |
| HO Viewer | DPM Service · all India | Network dashboard (read-only) |
| Regional Viewer | RSM Bengaluru South · RO Bengaluru | Network dashboard for the region |
| Dealer Admin | Kalyani Motors | Dealer dashboard, own 15 outlets |
| Workshop Manager | Anil K · pilot workshop | Workshop dashboard, approvals, settings |
| Supervisor | Vinod R · pilot workshop | Workshop dashboard, approvals |
| Technician | Suresh M · pilot workshop | Workshop dashboard (read-only register, own jobs) |

**Each role has its own home and menu on `/`**, with a **role switch in the top-right corner** and a small *Demo environment*
pill (REQ037): HO / RO / Network Admin see the network (no workshop operations in their menu) and reach the pilot outlet by
drilling down from the map (`#/outlet/S01-01`, read-only tabs); the Dealer Admin sees *My outlets* and *Escalated items*;
the workshop manager and supervisor start on **Today** (approvals waiting, late and due jobs with owners, machines not
working, one line per lift, escalations); the technician signs in to **`/app`** by default and can still open `/`
read-only. The Network Admin has **Reset demo** (restores the frozen pitch dataset; nothing added while testing is kept).
**The phone (shop-floor) view lives only at `/app`** (`frontend/app/index.html`, its own
sign-in for the three outlet roles, installable as the "Machine Care" PWA). Old `#/floor/...` and `#/tablet` links and
scanned QR stickers forward to `/app`. On a desktop browser `/app` is shown inside a phone frame; on a real phone it fills
the screen. Mobile OTP sign-in remains in the API (`/api/v1/auth/otp/*`, code 123456) but is no longer on the screen.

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

**Dummy equipment lists** (MSIL's real list is confidential): three samples on Master lists → Update the lists, built from the current lists each time; snapshots in `samples/equipment-lists/` (upload the in-app downloads, a snapshot uploaded after another list would retire that list's new types).

**Master lists** (Network Admin): machine types, maintenance tasks, outlet formats, bay types, outlets, versions and
requests. Download the template (.xlsx), fill it, upload it: row-level errors, then a preview (added / changed / retired),
then *Publish* creates a new version. *Add machine* offers only the types allowed for the outlet's format; workshops can
ask for a new type. Duplicate make + serial is blocked. Machines are deactivated with a reason, never deleted.

**Landing page and GIS map.** HO / RO / dealer users land on *Machine health across the network* (scope-filtered). The
map is drawn as SVG from `frontend/public/maps/india_official.geojson`: India's official outline (as per the Survey of
India, with Jammu & Kashmir and Ladakh in full) and its 36 states and UTs, from DataMeet (see
`frontend/public/maps/README.md` for source, licence and checks). Zoom, pan, click a state to zoom to it, layer toggles,
hover details. No tile layer, no world boundary data. Have the map checked against the Survey of India political map
before it is shown to MSIL. Benefits figures come from `config/benefits.json`
(titled *Estimated benefits*).

**Phone view (shop floor).** `/app` (e.g. `/app/#/home`, `/app/#/work?job=…`): Home with four big buttons (Machine not working, Work done, My jobs, Scan
sticker), a bottom bar, a language switch (EN / हिं / ಕನ್ನಡ, remembered per user), Help on every screen, a summary
before sending, in-app camera photos (gallery photos are refused as evidence), hold-to-record voice notes, QR scanning
with the browser camera (BarcodeDetector; pick-list fallback). Installable as a PWA ("Machine Care"); camera, scanning
and install need HTTPS (or localhost). Hindi and Kannada strings are in `frontend/src/i18n/hi.ts` / `kn.ts`
(**TODO: native speaker review**).

**Reports & budget.** Overview report and machine report as Excel or PDF (scope-filtered), and planned vs actual
maintenance cost by quarter (April to March). Machine pages show purchase cost, current value (straight-line, 15 years,
5% residual by default, shown as an assumption), warranty and an *AMC suggested* flag.

Backend checks: `tests/smoke_governance.py` (roles, scope, approvals, alerts, masters, reports),
`tests/smoke_workflow.py` and `tests/smoke_liftiot.py` (lift sensors, rules, health score, auto-ticket).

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

**Data labels.** The *Demo data* / *illustrative* badges were removed from every screen and from the Excel / PDF reports
(17 Dec). The sample bills, challans and POs generated for the history still say "sample, not a real document" on the
document itself.

Dealer onboarding and email / WhatsApp delivery of reminders are tagged **Proposed**.

| Page | What it does |
|---|---|
| **Equipment register** (`#/equipment`) | Every machine in the workshop (10 items: 2 two-post lifts, 8 workshop machines). The **Running** card counts units (18), not item types. **Register equipment** opens a wizard (type → details → maintenance plan) and generates a QR tag. **Edit** updates an existing item; **Remove** retires it (history is kept). |
| **Maintenance due & planning** (`#/planning`) | Planned tasks per equipment with next due date, schedule and calendar views, add / edit / reschedule, and the AMC and calibration renewal tracker. |
| **Alerts & reminders** (`#/alerts`) | Maintenance-due reminders (N days before, then overdue notice, then escalation after 7 days), 90/60/30-day contract reminders and open breakdowns. |
| **Maintenance completion** (`#/service`) | **Mark done** on a due task, or **Resolve** a breakdown ticket. Documents (invoice, delivery challan, PO, maintenance report, photo; PDF, PNG, JPG, WebP, up to 6 MB) can be attached but are optional. The **Documents** tab lists every document on file, including challans and POs uploaded from the shop floor. |

| **Lift monitoring** (`#/monitoring`) | The SME's sensor plan for the two lifts. *Lift health*: 0-100 score with reasons, six component scores (each with its sensor, metric, reasons and live values), carriage heights L/R, maintenance workflows (greasing, belt / chain, latch verification), edge-rule events and active alerts. *Trends*: motor-current creep, friction vibration, nut gap, carriage differential, motor temperature, loaded / unloaded runtime. *Sensors & architecture*: the SME table, edge layer, gateway & connectivity, cloud & analytics, every sensor's API and status. *Energy*: as before. GF-L02 is shown down (motor overload trip on a low R-phase supply), with the data behind that status. |

The technician sees the outlet dashboard read-only (no vendor contracts, SLA scorecards or contract renewals, enforced on
the server). The older lift drill-down pages (`VITE_SHOW_IOT=1`) are superseded by Lift monitoring.

## The pitch storyline (`backend/storyline.py`, `backend/masters.py`)

1. HO landing: East region ~79% on time, MASS and rural outlets behind and missing wheel aligners (sorted bars, 90% target).
2. Map → pilot outlet: 61% on time at go-live, 94% now.
3. Workshop manager · Today: 2 approvals waiting (camera cleaning with an in-app photo + checklist, 3 h; tyre-changer repair by
   the outside company with a bill, 27 h → past the 24 h limit, so it also shows on the Dealer Admin's escalated items),
   0 late, GF-L01 on Watch.
4. Lift monitoring: GF-L01 "screws need grease · greasing job raised for Suresh M, due today".
5. Technician on `/app`: the job "Grease screws" (304 / 500 cycles) → checklist, in-app photo, voice note → send.
6. Approvals → OK, close it: GF-L01 back to Good, 0 / 500 cycles.
7. GF-L02 ticket: three R-phase dips before the trip, timeline Reported → Seen → Fixed → Approved.
8. Audit log: real events (IoT raised the job, accepted, photo added, sent back, approved, date change approved, dips).
9. Network Admin · Master lists: upload the prepared version 2, preview, publish.
10. Reports: the GF-L01 machine report; benefits marked *Estimate* with the assumptions on hover.

Status words are the same everywhere: **OK / Working a little / Not working**, plus **Stop using** for lift safety problems
(lock not opening, not lowering, noise: always Stop using and P1). A second report on a machine with an open ticket is
added to that ticket. Escalation stays inside the outlet (technician → supervisor → workshop manager).

## Two-post lift monitoring (SME sensor plan)

The lift pages show **only the SME's content**: the five components (load & safety nuts, drive motors, lead screws &
bearings, carriage synchronization, usage & duty cycle), the SME's sensors (no brand names), the edge layer / gateway /
cloud architecture in the SME's words, and the three workflows (lubrication prompts, chain / belt tension, safety lock
verification). No energy tab, no gateway status, nothing worded as "raised by IoT" (alerts read *Predictive alert*,
*Maintenance plan*, *Edge rule*, *Lift check*). The pilot site is **Kalyani Bannerghatta Road** (`PILOT_SITE` in
`shared/registry.py`). Master lists has no Versions or Requests tabs.

| Component | Failure mode | Sensor (API) | Metric | Rules |
|---|---|---|---|---|
| Load & safety nuts | Thread wear, lubrication dry-out, nut drop | Inductive proximity on each carriage (`/telemetry/nut-gap`) | Load-nut to safety-nut gap L/R | Replace below 1.5 mm (warning), settled at 0.5 mm (critical → ticket); wear forecast |
| Drive motors (2) | Overheating, phase imbalance, overload | Split-core CTs (`/telemetry/energy-meter`), RTD per motor (`/telemetry/motor-temp`), phase relay | Current, voltage spikes, casing temperature | 75 °C warning, 90 °C critical → ticket; supply rules |
| Lead screws & bearings | Lack of grease, pitting, misalignment | Tri-axial MEMS + acoustic per column (`/telemetry/vibration`) | High-frequency vibration, friction noise spikes | Friction with current creep → greasing work order |
| Carriage synchronisation | Uneven lifting (chain/cable stretch or electronic drift) | Rotary encoder or laser ToF (`/telemetry/carriage-height`) | Left vs right height differential | **Edge:** buzzer / relay cut-off at 15–20 mm |
| Usage & duty cycle | Over-utilisation | Reed switch + current threshold (`/telemetry/reed-switch`) | Total cycles, loaded vs unloaded runtime | Above the rated 40 cycles a day |
| Safety latches | Latch not engaging | Limit switches L/R (`/telemetry/lock-status`) | Latch engaged at every resting height | Both must close at each resting height |

* **Edge rules** (SME): instant relay cut-off or buzzer if carriage height synchronisation drifts beyond 15–20 mm, or if
  current spikes indicate a mechanical jam (`simulator/lift_agent.py`, reported to `/api/v1/devices/gateway/edge-event`).
* **Cloud rules** (`backend/liftiot.py`, `backend/engine.py`): motor current during a standard lift against the lift's
  well-greased baseline (+10% warns, +15% serious); **greasing work order every 500 lift cycles or earlier when current creep
  and friction vibration (1.6x) cross together** (the lift's greasing plan becomes due today; the 3-month date is only a
  fallback; completing and approving the job resets the counter and the simulated friction); belt / chain inspection when
  travel time is 8% slower or start-up current settles slower; latch verification; nut-wear forecast.
* **Critical alerts open a breakdown ticket** automatically (or are linked to the lift's open one).
* Thresholds live in `shared/registry.py` (`EDGE_RULES`, `CLOUD_RULES`, `COMPONENTS`, `SENSOR_TYPES`).
* Health: if any component says *Act now* the lift says *Act now*; grease needed (+10% current) is *Watch*, +15% or 2.5x
  vibration is *Act now*. Friction is judged on the last 40 lifts, and only on lifts since the last greasing, so an approved
  greasing job puts the screws back to Good at 0 / 500 cycles.
* Demo state: both lifts are ATS ELGi twin-motor screw lifts (confirm from the nameplate; one value in `shared/registry.py`).
  GF-L01 was greased on day −38 and its friction rule has fired, so a greasing job is due today for Suresh M; its right load
  nut is at 1.9 mm (replacement in about 10 months). The history includes the encoder that slipped before the GF-L01
  breakdown 168 days ago (buzzer events, then a 41 mm Stop-using alarm). GF-L02 tripped on a low R-phase after 3 dips.
* The workshop manager can run **Test the buzzer rule** on a lift: the gateway drifts the carriages to 16.5 mm for 90 s.
* Checks: `tests/smoke_liftiot.py`.

Also in the maintenance module:

- **Breakdown Tickets:** priority, impact, assignee (in-house or vendor), response and fix SLA timers, escalation, activity log, contact vendor, and status flow (assigned → on site → waiting for parts → resolved → closed).
- **QR report** (`#/report/EQ-06`): a 3-tap mobile screen that raises a ticket and auto-assigns the AMC vendor.
- **Vendors & SLA:** 3 dummy vendors plus the in-house team, with response and fix SLA scorecards over 180 days.
- **Shop-floor phone app** (`/app`, technician, supervisor, workshop manager): today's jobs, machine list, add machine, work done, **upload documents** (delivery challans, purchase orders, bills, by camera or file) and machine not working. Old `#/floor` and `#/tablet` links redirect here.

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
