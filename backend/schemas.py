"""Payload contracts posted by the edge gateway for each sensor."""
from datetime import datetime
from typing import List, Literal, Optional, Union

from pydantic import BaseModel, Field


class Envelope(BaseModel):
    gateway_id: str = Field(..., examples=["GW-GF-L01"])
    device_id: str = Field(..., examples=["EM-GF-L01"])
    lift_id: str = Field(..., examples=["GF-L01"])
    ts: datetime = Field(..., description="Sample time at the gateway (ISO-8601 with offset)")
    seq: int = Field(..., description="Per-device sequence number")


# ---------- Energy meter (Selec MFM384 over Modbus RTU) ----------
class EnergyReadings(BaseModel):
    v_r: float = Field(..., description="Phase R voltage (V, L-N)")
    v_y: float
    v_b: float
    i_r: float = Field(..., description="Phase R current (A)")
    i_y: float
    i_b: float
    kw: float = Field(..., description="Total active power (kW)")
    pf: float = Field(..., description="Average power factor")
    hz: float
    kwh_import: float = Field(..., description="Cumulative import energy register (kWh)")


class ModbusInfo(BaseModel):
    slave_id: int = 1
    baud: int = 9600


class EnergyMeterPayload(Envelope):
    model: str = "Selec MFM384-C-CE"
    modbus: ModbusInfo = ModbusInfo()
    readings: EnergyReadings


# ---------- Hydraulic pressure transmitter (4-20 mA) ----------
class PressureReadings(BaseModel):
    ma: float = Field(..., description="Loop current (mA)")
    bar: float = Field(..., description="Scaled pressure, 0-250 bar")


class HydraulicPressurePayload(Envelope):
    model: str = "WIKA pressure transmitter 0-250 bar"
    readings: PressureReadings


# ---------- Oil level switch + PT100 ----------
class OilReadings(BaseModel):
    level_ok: bool = Field(..., description="Float switch: true = level above minimum")
    temp_c: Optional[float] = Field(None, description="Oil temperature, null on probe fault")
    pt100_ohm: Optional[float] = None
    probe_fault: Optional[Literal["OPEN_CIRCUIT", "SHORT_CIRCUIT"]] = None


class OilHealthPayload(Envelope):
    model: str = "Filpro float switch + PT100 RTD"
    readings: OilReadings


# ---------- Arm-lock proximity switches ----------
class LockReadings(BaseModel):
    left_locked: bool
    right_locked: bool


class LockStatusPayload(Envelope):
    model: str = "Autonics PR18-8DP"
    readings: LockReadings


# ---------- Voltage & phase monitoring relay ----------
class PhaseReadings(BaseModel):
    relay: Literal["HEALTHY", "TRIPPED"]
    fault: Optional[Literal["UNDER_VOLTAGE", "OVER_VOLTAGE", "PHASE_LOSS", "PHASE_IMBALANCE", "PHASE_SEQUENCE"]] = None


class PhaseMonitorPayload(Envelope):
    model: str = "Selec 600VPR-310/520-CE"
    readings: PhaseReadings


# ---------- Load-nut / safety-nut gap: inductive proximity sensor on each carriage (4-20 mA) ----------
class NutGapReadings(BaseModel):
    gap_l_mm: float = Field(..., description="Left column: gap between load nut and safety nut (mm)")
    gap_r_mm: float = Field(..., description="Right column (mm)")
    loaded: bool = Field(False, description="Measured with a vehicle on the arms")
    height_mm: Optional[float] = Field(None, description="Resting height the reading was taken at")


class NutGapPayload(Envelope):
    model: str = "Inductive proximity sensor 4-20 mA"
    readings: NutGapReadings


# ---------- Motor casing temperature: PT100 RTD per drive motor ----------
class MotorTempReadings(BaseModel):
    temp_l_c: float = Field(..., description="Left drive motor casing temperature (°C)")
    temp_r_c: float = Field(..., description="Right drive motor casing temperature (°C)")


class MotorTempPayload(Envelope):
    model: str = "PT100 RTD + RS485 RTD module"
    readings: MotorTempReadings


# ---------- Lead-screw / bearing vibration + acoustic: tri-axial MEMS accelerometer per column ----------
class VibrationReadings(BaseModel):
    rms_l_g: float = Field(..., description="Left column vibration RMS (g)")
    rms_r_g: float
    hf_l_g: float = Field(..., description="Left column high-frequency band 2-10 kHz (g): friction / pitting")
    hf_r_g: float
    noise_db: float = Field(..., description="Acoustic level near the screws (dB)")
    noise_peak: bool = Field(False, description="Friction noise spike in this second")
    motor_on: bool = True


class VibrationPayload(Envelope):
    model: str = "Tri-axial MEMS accelerometer + acoustic sensor"
    readings: VibrationReadings


# ---------- Carriage height: laser time-of-flight per column ----------
class CarriageHeightReadings(BaseModel):
    height_l_mm: float
    height_r_mm: float
    diff_mm: float = Field(..., description="Left minus right carriage height (mm)")


class CarriageHeightPayload(Envelope):
    model: str = "Laser ToF distance sensor"
    readings: CarriageHeightReadings


# ---------- Home-position reed switch + cycle counter ----------
class ReedReadings(BaseModel):
    at_home: bool = Field(..., description="Carriage fully down")
    cycle_count: int = Field(..., description="Lift cycles counted by the gateway since commissioning")


class ReedSwitchPayload(Envelope):
    model: str = "Magnetic reed switch"
    readings: ReedReadings


# ---------- Edge rule fired on the gateway (buzzer / "Stop using" alarm; the motor circuit is never switched) ----------
class EdgeEvent(BaseModel):
    gateway_id: str
    lift_id: str
    ts: datetime
    rule: Literal["SYNC_BUZZER", "SYNC_STOP", "JAM_STOP"]
    action: Literal["BUZZER", "ALARM_STOP"]
    value: float = Field(..., description="Measured value that fired the rule (mm or A)")
    limit: float
    detail: Optional[str] = None


# ---------- Gateway heartbeat ----------
class GatewayHeartbeat(BaseModel):
    gateway_id: str = Field(..., examples=["GW-GF-L01"])
    lift_id: str
    ts: datetime
    model: str = "ESP32 industrial IoT gateway"
    fw: str = Field(..., examples=["2.4.1"])
    uptime_s: int
    network: Literal["4G", "WiFi", "LAN"] = "4G"
    rssi_dbm: int
    queue_depth: int = 0
    modbus_errors: int = 0
    cpu_temp_c: float
    ntp_synced: bool = True
    pkts_sent_24h: Optional[int] = None
    pkts_lost_24h: Optional[int] = None


# ---------- Store-and-forward backlog ----------
class BatchRecord(BaseModel):
    endpoint: Literal["energy-meter", "hydraulic-pressure", "oil-health", "lock-status", "phase-monitor", "gateway-heartbeat",
                      "nut-gap", "motor-temp", "vibration", "carriage-height", "reed-switch", "edge-event"]
    payload: dict


class BatchUpload(BaseModel):
    gateway_id: str
    records: List[BatchRecord]


class Accepted(BaseModel):
    status: Literal["accepted"] = "accepted"
    device_id: str
    seq: Optional[int] = None


AnyPayload = Union[EnergyMeterPayload, HydraulicPressurePayload,
                   OilHealthPayload, LockStatusPayload, PhaseMonitorPayload]
