# Astrikos IEMS: two-post lift monitoring and maintenance demo

This demo has two parts:

1. **Workshop maintenance (software only).** Equipment register, maintenance due, reminders, breakdown tickets, AMC and
   vendor SLA, maintenance completion with documents, and the technicians' shop-floor screens. It covers the workshop machinery
   only (no office or utility equipment): 2 electro-mechanical (screw-drive) two-post lifts, GF-L01 and GF-L02, and
   8 workshop machines.
2. **Two-post lift monitoring (IoT) – proposed.** Sensor kit, gateways and lift analytics. The backend and gateway
   simulator still run, but these screens are hidden in the dashboard (see below).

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
