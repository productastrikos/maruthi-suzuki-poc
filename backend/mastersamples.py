"""Dummy equipment lists for the network team to upload (MSIL's real "List of Equipment.xlsx" is confidential).

Each sample is the CURRENT master (so outlet and format codes always match) with one clear, visible change. After publishing,
the add-machine screens (desktop and phone) offer only the types the outlet's format allows, and the server refuses others.

  1  New machines for main workshops ... adds AC recharge machine, headlight tester and brake tester; the first two are
                                         mandatory for ARENA and NEXA, so the pilot outlet shows them as missing
  2  Tighter list for compact formats .. retires the scissor lift, nitrogen inflator no longer allowed in ARENA workshops,
                                         wheel aligner becomes mandatory for extension workshops
  3  Bodyshop list ..................... adds spray booth, dent puller and paint-mixing scale for bodyshop formats
"""
from .xlsx import read_xlsx, write_xlsx

M = "Mandatory"

SAMPLES = {
    1: {"file": "equipment-list-1-new-machines-main-workshops.xlsx", "title": "New machines for main workshops",
        "what": "Adds 3 machine types. AC recharge machine and headlight tester become mandatory for ARENA and NEXA workshops "
                "(the pilot outlet will show them as missing until registered); brake tester is optional.",
        "types": [["AC-RR", "Air conditioning", "AC refrigerant recovery & recharge machine", "R134a|R1234yf", "Normal", "Yes", "No"],
                  ["HLT", "Electrical", "Headlight aligner / tester", "Camera|Optical", "Normal", "Yes", "No"],
                  ["BRK-T", "Testing", "Brake tester (roller)", "2-wheel|4-wheel", "Very important", "Yes", "No"]],
        "tasks": [["AC-RR", "Leak test, hoses and recovery filter check", "Inspection", "Monthly", "3", "In-house", "Photo+Checklist"],
                  ["AC-RR", "Scale and pressure gauge calibration", "Calibration", "Yearly", "30", "Outside company", "Certificate"],
                  ["HLT", "Lens cleaning and level check", "Preventive", "Monthly", "3", "In-house", "Photo+Checklist"],
                  ["HLT", "Calibration against the reference screen", "Calibration", "Yearly", "30", "Outside company", "Certificate"],
                  ["BRK-T", "Roller and chain inspection", "Inspection", "Quarterly", "7", "In-house", "Photo+Checklist"],
                  ["BRK-T", "Load cell calibration", "Calibration", "Yearly", "30", "Outside company", "Certificate"]],
        "rules": {"AC-RR": {"ARENA": f"{M}:1", "NEXA": f"{M}:1", "EXT": "Optional", "NEXA_RURAL": "Optional"},
                  "HLT": {"ARENA": f"{M}:1", "NEXA": f"{M}:1", "EXT": "Optional", "RURAL": "Optional"},
                  "BRK-T": {"ARENA": "Optional", "NEXA": "Optional"}}},
    2: {"file": "equipment-list-2-tighter-compact-formats.xlsx", "title": "Tighter list for compact formats",
        "what": "Retires the scissor lift (no new ones; existing machines keep their history), stops nitrogen tyre inflators being "
                "added in ARENA workshops, and makes the wheel aligner mandatory for extension workshops.",
        "retire": ["LIFT-SC"],
        "change": {"N2": {"ARENA": "N/A"}, "ALIGN": {"EXT": f"{M}:1"}}},
    3: {"file": "equipment-list-3-bodyshop.xlsx", "title": "Bodyshop list",
        "what": "Adds spray booth, dent puller and paint-mixing scale. Mandatory for Bodyshop on Wheels, optional for ARENA and "
                "NEXA workshops.",
        "types": [["PAINT", "Bodyshop", "Spray paint booth", "Downdraft|Semi-downdraft", "Very important", "No", "No"],
                  ["DENT", "Bodyshop", "Dent puller / spotter", "", "Normal", "No", "No"],
                  ["PSCALE", "Bodyshop", "Paint-mixing scale", "", "Normal", "Yes", "No"]],
        "tasks": [["PAINT", "Filter change and airflow check", "Preventive", "Monthly", "3", "In-house", "Photo+Checklist"],
                  ["PAINT", "Burner and fire-safety inspection", "Inspection", "Half-yearly", "14", "Outside company", "Bill"],
                  ["DENT", "Cable, tips and earth clamp check", "Inspection", "Monthly", "3", "In-house", "Photo+Checklist"],
                  ["PSCALE", "Scale calibration with test weights", "Calibration", "Quarterly", "7", "In-house", "Photo+Checklist"]],
        "rules": {"PAINT": {"BOW": f"{M}:1", "ARENA": "Optional", "NEXA": "Optional"},
                  "DENT": {"BOW": f"{M}:1", "ARENA": "Optional", "NEXA": "Optional"},
                  "PSCALE": {"BOW": f"{M}:1", "ARENA": "Optional", "NEXA": "Optional"}}},
}


def sample_xlsx(masters, n):
    s = SAMPLES.get(n)
    if not s:
        raise ValueError("unknown sample")
    wb = read_xlsx(masters.template_xlsx())
    fmts = wb["applicability"][0][1:]
    have = {r[0].upper() for r in wb["machine_types"][1:] if r}
    for row in s.get("types", []):
        if row[0] not in have:
            wb["machine_types"].append(list(row))
            wb["maintenance_tasks"] += [list(t) for t in s["tasks"] if t[0] == row[0]]
            wb["applicability"].append([row[0]] + [s["rules"][row[0]].get(f, "N/A") for f in fmts])
    if s.get("retire"):
        gone = set(s["retire"])
        for sheet in ("machine_types", "maintenance_tasks", "applicability"):
            wb[sheet] = [wb[sheet][0]] + [r for r in wb[sheet][1:] if r and r[0].upper() not in gone]
    for tc, rules in s.get("change", {}).items():
        for r in wb["applicability"][1:]:
            if r and r[0].upper() == tc:
                for f, v in rules.items():
                    if f in fmts:
                        while len(r) <= fmts.index(f) + 1:
                            r.append("N/A")
                        r[fmts.index(f) + 1] = v
    wb["instructions"].append([f"SAMPLE {n} (dummy, MSIL's real list is confidential): {s['title']}. {s['what']}"])
    wb["instructions"].append(["Upload it under Master lists -> Update the lists, check the preview, then Publish."])
    return write_xlsx([(name, rows, [140] if name == "instructions" else None) for name, rows in wb.items()])


def catalogue():
    return [{"n": n, "file": s["file"], "title": s["title"], "what": s["what"]} for n, s in SAMPLES.items()]
