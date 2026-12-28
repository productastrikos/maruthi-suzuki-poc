"""Plain words for the shop-floor phone app: two-word job names, real checklists with big tick buttons, short bay labels and
the lift problems that always mean "Stop using". Every text has an i18n key so the phone shows it in Hindi or Kannada."""
import re

# (keywords in the task, i18n key, two-word English name, checklist [(key, English)])
TASKS = [
    (("grease lead screw", "grease lead screws"), "task.grease", "Grease screws",
     [("chk.oldGrease", "Old grease wiped off"), ("chk.newGrease", "Fresh grease on both screws"), ("chk.nutsGreased", "Nuts greased"),
      ("chk.latchClick", "Latches click at each height"), ("chk.limitStop", "Limit switches stop the lift")]),
    (("pre-use", "daily check"), "task.dailyCheck", "Daily check",
     [("chk.armsOk", "Arms and pads OK"), ("chk.latchClick", "Latches click at each height"), ("chk.noNoise", "No noise when lifting"),
      ("chk.floorClear", "Floor around the lift clear")]),
    (("lifting-nut", "nut wear", "anchor"), "task.nutCheck", "Nut & bolt check",
     [("chk.nutGap", "Nut gap measured"), ("chk.anchorBolts", "Anchor bolts tight"), ("chk.cables", "Cables and switches OK"),
      ("chk.testLift", "Test lift with a car")]),
    (("load test", "safety certificate"), "task.loadTest", "Load test",
     [("chk.loadTest", "Lift held the test load"), ("chk.certificate", "Certificate received")]),
    (("lens", "target cleaning", "camera"), "task.clean", "Clean cameras",
     [("chk.lens", "Lens cleaned"), ("chk.targets", "Targets wiped"), ("chk.checkCar", "Checked on one car")]),
    (("calibration", "accuracy", "self-calibration", "test weight"), "task.calibrate", "Calibration",
     [("chk.calibrated", "Calibration done"), ("chk.reading", "Reading checked against the standard"), ("chk.sticker", "Date sticker updated")]),
    (("lubricate", "lubrication"), "task.lubricate", "Oil & grease",
     [("chk.cleaned", "Dirt cleaned off"), ("chk.oiled", "Moving parts oiled"), ("chk.testRun", "Test run OK")]),
    (("pneumatic", "air"), "task.airCheck", "Air check",
     [("chk.airLeak", "No air leaks"), ("chk.pressure", "Pressure OK"), ("chk.testRun", "Test run OK")]),
    (("membrane", "filter"), "task.filter", "Filter check",
     [("chk.filterClean", "Filter clean or changed"), ("chk.purity", "Purity checked"), ("chk.testRun", "Test run OK")]),
    (("lead and clamp", "clamp", "terminal"), "task.leads", "Leads & clamps",
     [("chk.leads", "Leads not cut or burnt"), ("chk.clamps", "Clamps tight"), ("chk.testRun", "Test run OK")]),
    (("meter",), "task.meter", "Meter check",
     [("chk.reading", "Reading checked against the standard"), ("chk.noLeak", "No leaks")]),
    (("pm visit", "pm:", "half-yearly pm", "quarterly pm", "check visit"), "task.visit", "Company visit",
     [("chk.visitDone", "Company visit done"), ("chk.report", "Report received")]),
]
DEFAULT = ("task.maintenance", "Maintenance", [("chk.workDone", "Work done as planned"), ("chk.testRun", "Test run OK")])
REPAIR = ("task.repair", "Repair", [("chk.repairTest", "Machine tested after the repair"), ("chk.guards", "Guards and covers back on"),
                                     ("chk.areaClean", "Area cleaned")])


def task_words(task, breakdown=False):
    """(i18n key, two-word name, [{key, item}]) for a task text."""
    if breakdown:
        k, short, items = REPAIR
    else:
        t = (task or "").lower()
        k, short, items = next(((key, s, it) for words, key, s, it in TASKS if any(w in t for w in words)), DEFAULT)
    return k, short, [{"key": ck, "item": ci} for ck, ci in items]


# Lift problems that always mean "Stop using", whatever the technician answers to "Can it be used?"
LIFT_STOP_PROBLEMS = {"Lock not opening", "Not lowering", "Noise / shaking"}

BAY_TYPE_KEY = {"EXP": "bay.express", "TECH": "bay.tech", "DIAG": "bay.diag", "BODY": "bay.body", "ALIGN": "bay.align",
                "WASH": "bay.wash", "PARK": "bay.park", "ELEC": "bay.elec", "TWO_TECH": "bay.twoTech"}


def bay_short(bay):
    """"Bay 02 · Tech" from a bay record (number may be GF-02)."""
    if not bay:
        return None
    num = re.sub(r"^[A-Z]+-", "", str(bay.get("number") or ""))
    name = str(bay.get("type_name") or "").split(" (")[0]
    return f"Bay {num} · {name}"
