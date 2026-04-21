"""Square Wave Angle Tracking experiment for QUBE-Servo 3.

Implements a PID controller that tracks a square-wave motor position reference.
- Control loop runs at 100Hz (driven by driver.read_outputs() hardware cadence)
- Data yielded every 4th sample → ~25Hz stream to the lab server
- All angles reported in degrees (more intuitive in the frontend plots)
"""

import logging

import asyncio
import math
import time
from typing import AsyncGenerator

import config  # noqa: F401 — ensures sys.path is patched before any pal import
from experiments.base import ExperimentPlugin
from hardware.qube_servo3 import QubeServo3Driver

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

_RAD_TO_DEG = 180.0 / math.pi


class SquareWaveTracking(ExperimentPlugin):
    name          = "square_wave_tracking"
    display_name  = "Square Wave Angle Tracking"
    hardware_type = "qube_servo3"

    data_channels = [
        "angle_reference_deg",
        "angle_measured_deg",
        "control_voltage",
        "motor_current",
        "pendulum_position_deg",
    ]

    params_schema = {
        "angle_deg": {
            "type": "float", "min": 0, "max": 90, "default": 45,
            "label": "Amplitude (deg)",
        },
        "period_sec": {
            "type": "float", "min": 0.5, "max": 30, "default": 4.0,
            "label": "Period (s)",
        },
        "kp": {
            "type": "float", "min": 0, "max": 50, "default": 10.0,
            "label": "Proportional Gain",
        },
        "ki": {
            "type": "float", "min": 0, "max": 10, "default": 1.0,
            "label": "Integral Gain",
        },
        "kd": {
            "type": "float", "min": 0, "max": 5, "default": 0.1,
            "label": "Derivative Gain",
        },
    }

    def __init__(self):
        self._stop_event = asyncio.Event()

    async def run(
        self, hardware: QubeServo3Driver, params: dict
    ) -> AsyncGenerator[dict, None]:
        self._stop_event.clear()

        amplitude_rad = float(params.get("angle_deg",  45)) / _RAD_TO_DEG
        period        = float(params.get("period_sec", 4.0))
        kp            = float(params.get("kp",        10.0))
        ki            = float(params.get("ki",         1.0))
        kd            = float(params.get("kd",         0.1))

        dt           = 1.0 / 100   # 100Hz nominal
        integral     = 0.0
        prev_error   = 0.0
        sample_count = 0
        start_time   = time.monotonic()

        await hardware.set_led(0, 1, 0)  # green = running

        while not self._stop_event.is_set():
            await hardware.read_outputs()   # blocks ~10ms (100Hz hardware cadence)

            t = time.monotonic() - start_time

            # Square wave: +amplitude for first half of period, -amplitude for second half
            reference_rad = amplitude_rad if (t % period) < (period / 2) else -amplitude_rad
            measured_rad  = hardware.motor_position

            error      = reference_rad - measured_rad
            integral  += error * dt
            derivative = (error - prev_error) / dt
            voltage    = kp * error + ki * integral + kd * derivative
            prev_error = error

            logger.info(
                "t=%.2fs ref=%.1f° meas=%.1f° err=%.1f° int=%.1f° der=%.1f° volt=%.2fV",
                t, reference_rad * _RAD_TO_DEG, measured_rad * _RAD_TO_DEG,
                error * _RAD_TO_DEG, integral * _RAD_TO_DEG, derivative * _RAD_TO_DEG,
                voltage,
            )
            await hardware.set_voltage(voltage)

            sample_count += 1
            if sample_count % 4 == 0:   # downsample 100Hz → 25Hz
                yield {
                    "timestamp":             round(t, 4),
                    "angle_reference_deg":   round(reference_rad * _RAD_TO_DEG, 4),
                    "angle_measured_deg":    round(measured_rad  * _RAD_TO_DEG, 4),
                    "control_voltage":       round(voltage, 4),
                    "motor_current":         round(hardware.motor_current, 4),
                    "pendulum_position_deg": round(hardware.pendulum_position * _RAD_TO_DEG, 4),
                }

        await hardware.set_voltage(0)
        await hardware.set_led(1, 0, 0)  # red = stopped

    async def stop(self):
        """Signal the run() loop to exit after the current sample."""
        self._stop_event.set()
