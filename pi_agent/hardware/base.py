from abc import ABC, abstractmethod


class HardwareDriver(ABC):
    """Abstract base for all hardware drivers.

    Only initialize() and cleanup() are enforced here. Hardware-specific
    control methods (set_voltage, set_joint_positions, etc.) are defined on
    each concrete subclass. Experiments receive the concrete driver type they
    need, so no generic command interface is forced across all hardware.
    """

    hardware_type: str  # must match ExperimentPlugin.hardware_type

    @abstractmethod
    async def initialize(self): ...

    @abstractmethod
    async def cleanup(self): ...
