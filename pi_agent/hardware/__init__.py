"""Hardware driver factory.

Imports the concrete driver only when requested, so modules that import
from pi_agent.hardware do not fail on machines where the Quanser SDK is
not installed (e.g. the development Mac).
"""

from pi_agent.hardware.base import HardwareDriver


def get_driver(hardware_type: str) -> HardwareDriver:
    """Return an uninitialised driver instance for the given hardware type."""
    if hardware_type == "qube_servo3":
        from pi_agent.hardware.qube_servo3 import QubeServo3Driver
        return QubeServo3Driver()
    raise ValueError(f"No driver registered for hardware type: '{hardware_type}'")
