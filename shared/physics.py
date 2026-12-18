"""Lift electro-hydraulic model: the relationships between load, pressure, current and speed.

Used by the gateway agent to produce sensor values, by the history loader, and by the
platform to estimate vehicle load from cylinder pressure.
"""
import random

CARRIAGE_KG = 320            # arms + carriages carried by the cylinders
K_BAR_PER_KG = 0.041         # static cylinder pressure per kg lifted
FLOW_BAR = 9.0               # extra pressure while the pump is delivering
LOCK_RESIDUAL_BAR = 5.0      # pressure left once the load sits on the mechanical locks

I_NO_LOAD_A = 2.35           # motor phase current with the pump unloaded
I_PER_BAR = 0.0122           # extra phase current per bar of pump pressure
PF_BASE = 0.74
PF_PER_BAR = 0.0006

V_NOMINAL = 236.0            # phase-to-neutral volts at the workshop DB
RISE_SPEED_MMS = 42.0        # nominal carriage rise speed
LOWER_SPEED_MMS = 55.0
LOCK_DROP_MM = 35            # carriage settles this far onto the locks
FULL_STROKE_MM = 1800

# Vehicle mix seen in a Maruti service workshop (kg kerb weight + typical contents)
VEHICLE_CLASSES = [
    ("Hatchback", 0.46, 820, 990),
    ("Sedan / compact SUV", 0.34, 990, 1240),
    ("SUV / MUV", 0.20, 1240, 1560),
]

# Time on lift by job type (minutes)
JOB_TYPES = [
    ("Periodic service", 0.38, 30, 65, (1450, 1760)),
    ("Underbody / oil change", 0.20, 15, 30, (1550, 1780)),
    ("Brakes / wheels", 0.20, 25, 55, (520, 900)),
    ("Suspension / steering", 0.14, 55, 130, (900, 1600)),
    ("Clutch / major repair", 0.08, 120, 230, (1500, 1760)),
]


TRAITS_SEED = 20261202


def lift_traits(lift_id: str) -> dict:
    """Fixed manufacturing/installation spread of each lift (same values everywhere)."""
    r = random.Random(f"{TRAITS_SEED}-{lift_id}")
    return {"speed_k": r.uniform(0.965, 1.035), "energy_k": r.uniform(0.97, 1.03),
            "gap0": r.uniform(3.0, 7.5), "busy": r.uniform(0.9, 1.12)}


def pick_vehicle(rng: random.Random):
    r = rng.random()
    acc = 0.0
    for name, p, lo, hi in VEHICLE_CLASSES:
        acc += p
        if r <= acc:
            return name, rng.uniform(lo, hi)
    name, _, lo, hi = VEHICLE_CLASSES[-1]
    return name, rng.uniform(lo, hi)


def pick_job(rng: random.Random):
    r = rng.random()
    acc = 0.0
    for name, p, lo, hi, (h_lo, h_hi) in JOB_TYPES:
        acc += p
        if r <= acc:
            return name, rng.uniform(lo, hi), rng.uniform(h_lo, h_hi)
    name, _, lo, hi, (h_lo, h_hi) = JOB_TYPES[-1]
    return name, rng.uniform(lo, hi), rng.uniform(h_lo, h_hi)


def static_pressure(load_kg: float) -> float:
    return K_BAR_PER_KG * (load_kg + CARRIAGE_KG)


def raise_pressure(load_kg: float) -> float:
    return static_pressure(load_kg) + FLOW_BAR


def load_from_pressure(raise_bar: float) -> float:
    return max(0.0, (raise_bar - FLOW_BAR) / K_BAR_PER_KG - CARRIAGE_KG)


def run_current(pump_bar: float, energy_factor: float = 1.0) -> float:
    return (I_NO_LOAD_A + I_PER_BAR * pump_bar) * energy_factor


def power_factor(pump_bar: float) -> float:
    return min(0.86, PF_BASE + PF_PER_BAR * pump_bar)


def kw(v_avg: float, i_avg: float, pf: float) -> float:
    return 3 * v_avg * i_avg * pf / 1000.0


def pressure_to_ma(bar: float) -> float:
    return 4.0 + 16.0 * max(0.0, min(bar, 250.0)) / 250.0


def mm_to_ma(mm: float) -> float:
    return 4.0 + 16.0 * max(0.0, min(mm, 2000.0)) / 2000.0


def pt100_ohm(temp_c: float) -> float:
    return 100.0 * (1 + 3.9083e-3 * temp_c - 5.775e-7 * temp_c * temp_c)


# ---------------------------------------------------------------- lead screws, nuts, motors (SME sensor kit)
# Lead screws dry out between greasings: friction raises the motor current (10-15% creep before failure), the
# high-frequency vibration band and the friction noise spikes. Greasing resets it.
LUBE_DRY_DAYS = 42.0         # days of normal use until the screws are fully dry
VIB_RMS_G = 0.085            # vibration RMS on the bearing housing while moving, well greased
VIB_HF_G = 0.018             # high-frequency band 2-10 kHz, well greased
NOISE_DB = 61.0              # acoustic level near the screws while moving
AMBIENT_C = 31.0             # workshop temperature at the motor casing
SYNC_IDLE_MM = 0.8           # carriage differential at rest (controller re-levels)


def dryness(days_since_grease: float) -> float:
    return min(1.0, max(0.0, days_since_grease / LUBE_DRY_DAYS)) ** 1.3


def screw_current_factor(dry: float) -> float:
    return 1.0 + 0.15 * dry                     # fully dry screws: +15% motor current on the same load


def hf_factor(dry: float) -> float:
    return 1.0 + 1.1 * dry ** 1.4


def noise_peak_p(dry: float) -> float:
    """Chance of a friction noise spike in any second the motor runs."""
    return 0.01 + 0.10 * dry * dry


def nut_gap_at(gap_now: float, wear_per_day: float, days_before_now: float) -> float:
    return gap_now + wear_per_day * max(0.0, days_before_now)
