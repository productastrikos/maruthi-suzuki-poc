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


# ---------- Column height (2x ultrasonic) ----------
class HeightReadings(BaseModel):
    left_mm: Optional[float] = Field(None, description="null when the loop current is out of range (sensor fault)")
    right_mm: Optional[float] = None
    left_ma: Optional[float] = None
    right_ma: Optional[float] = None


class ColumnHeightPayload(Envelope):
    model: str = "Ultrasonic range finder 4-20 mA"
    readings: HeightReadings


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


# ---------- Gateway heartbeat ----------
class GatewayHeartbeat(BaseModel):
    gateway_id: str = Field(..., examples=["GW-GF-L01"])
    lift_id: str
    ts: datetime
    model: str = "WittelB WIN-GW-4G+RS485"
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
    endpoint: Literal["energy-meter", "hydraulic-pressure", "column-height", "oil-health",
                      "lock-status", "phase-monitor", "gateway-heartbeat"]
    payload: dict


class BatchUpload(BaseModel):
    gateway_id: str
    records: List[BatchRecord]


class Accepted(BaseModel):
    status: Literal["accepted"] = "accepted"
    device_id: str
    seq: Optional[int] = None


AnyPayload = Union[EnergyMeterPayload, HydraulicPressurePayload, ColumnHeightPayload,
                   OilHealthPayload, LockStatusPayload, PhaseMonitorPayload]
