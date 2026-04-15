"""QubeServo3Driver — wraps pal.products.qube.QubeServo3.

All blocking SDK calls (constructor, read_outputs, terminate) run in a thread
via asyncio.to_thread() so the event loop is never blocked during hardware I/O.
write_voltage() and write_led() are fast non-blocking calls and run directly.

The pal package is importable because pi_agent/config.py (always imported first)
patches sys.path to include Q_libraries/python/.
"""

import asyncio

# config import must come before pal so sys.path is patched first
import pi_agent.config  # noqa: F401

from pi_agent.hardware.base import HardwareDriver
from pal.products.qube import QubeServo3 as _QubeServo3


class QubeServo3Driver(HardwareDriver):
    hardware_type = "qube_servo3"

    _BOARD_OPTIONS = (
        "deadband_compensation=0.3;"
        "pwm_en=0;"
        "enc0_velocity=3.0;"
        "enc1_velocity=3.0;"
        "min_diode_compensation=0.3;"
        "max_diode_compensation=1.5"
    )

    def __init__(self, frequency: int = 100):
        self._frequency = frequency
        self._qube: _QubeServo3 | None = None

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    async def initialize(self):
        """Open the HIL card and start the 100Hz read task."""
        self._qube = await asyncio.to_thread(
            _QubeServo3,
            hardware=1,
            frequency=self._frequency,
            readMode=1,
            boardSpecificOptions=self._BOARD_OPTIONS,
        )

    async def cleanup(self):
        """Set voltage to 0, LED to red, stop task, close card."""
        if self._qube is not None:
            await asyncio.to_thread(self._qube.terminate)
            self._qube = None

    # ------------------------------------------------------------------
    # Control outputs (fast — no thread needed)
    # ------------------------------------------------------------------

    async def set_voltage(self, v: float):
        """Apply motor voltage. The SDK clips the value to ±15V."""
        self._qube.write_voltage(v)

    async def set_led(self, r: float, g: float, b: float):
        """Set the RGB LED. Each channel is 0.0–1.0."""
        self._qube.write_led([r, g, b])

    # ------------------------------------------------------------------
    # Sensor inputs (blocking — run in thread)
    # ------------------------------------------------------------------

    async def read_outputs(self):
        """Wait for the next hardware sample (~10ms at 100Hz) and update fields."""
        await asyncio.to_thread(self._qube.read_outputs)

    # ------------------------------------------------------------------
    # Sensor properties — read AFTER read_outputs()
    # ------------------------------------------------------------------

    @property
    def motor_position(self) -> float:
        """Motor shaft angle in radians (encoder counts × 2π/2048)."""
        return float(self._qube.motorPosition)

    @property
    def motor_speed(self) -> float:
        """Motor shaft angular velocity in rad/s."""
        return float(self._qube.motorSpeed)

    @property
    def pendulum_position(self) -> float:
        """Pendulum angle in radians (second encoder × 2π/2048)."""
        return float(self._qube.pendulumPosition)

    @property
    def pendulum_speed(self) -> float:
        """Pendulum angular velocity in rad/s (QubeServo3 only, channel 14001)."""
        return float(self._qube.pendulumSpeed)

    @property
    def motor_current(self) -> float:
        """Motor current in Amps (analog channel 0)."""
        return float(self._qube.motorCurrent[0])

    @property
    def amplifier_fault(self) -> bool:
        return bool(self._qube.amplifierFault)

    @property
    def motor_stall_detected(self) -> bool:
        return bool(self._qube.motorStallDetected)

    @property
    def motor_stall_error(self) -> bool:
        return bool(self._qube.motorStallError)
