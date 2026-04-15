from abc import ABC, abstractmethod
from typing import AsyncGenerator


class ExperimentPlugin(ABC):
    """Abstract base for all experiment plugins.

    Each subclass defines:
    - name: unique slug used in WS protocol messages
    - display_name: human-readable name shown in the UI
    - hardware_type: must match HardwareDriver.hardware_type on this Pi
    - data_channels: list of keys present in every data payload dict — tells
      the frontend which time-series to plot (no hardcoded channel names)
    - params_schema: dict of parameter descriptors — drives the dynamic form
      in ExperimentControls.tsx (no hardcoded fields)

    Adding an experiment = drop a .py file here, restart Pi agent.
    """

    name: str
    display_name: str
    hardware_type: str
    data_channels: list[str]
    params_schema: dict

    @abstractmethod
    async def run(self, hardware, params: dict) -> AsyncGenerator[dict, None]:
        """Async generator. Yields data point dicts at ~25Hz until stop() is called.

        hardware is the concrete driver instance for this node
        (e.g. QubeServo3Driver). The experiment uses driver-specific methods
        directly — no common command interface is assumed.
        """
        ...

    @abstractmethod
    async def stop(self):
        """Signal run() to exit cleanly after the current sample completes."""
        ...
