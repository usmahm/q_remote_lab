# Phase 2 — Pi Agent Implementation Plan

## Context

The server (Phase 1) is complete. Phase 2 builds the software that runs on each Raspberry Pi
node. Its job is to:

1. Connect to the Lab Server over LAN via WebSocket and register the node
2. Expose hardware through a driver abstraction so experiments don't know SDK details
3. Run experiments (control loops) on command, stream data back at 25Hz
4. Serve an MJPEG video stream on port 8080 (LAN only)
5. Be extensible: dropping a new `.py` file in `experiments/` and restarting is all it takes

---

## SDK Findings (from Q_libraries/python/pal/products/qube.py)

`QubeServo3` is a synchronous class — the HIL card opens in `__init__`. Key API:

```python
from pal.products.qube import QubeServo3

qube = QubeServo3(
    hardware=1,       # 1 = real hardware
    frequency=100,    # task-based I/O at 100Hz
    readMode=1,       # task-based (blocks in read until next sample)
    boardSpecificOptions='deadband_compensation=0.3;pwm_en=0;enc0_velocity=3.0;enc1_velocity=3.0;min_diode_compensation=0.3;max_diode_compensation=1.5'
)

qube.read_outputs()    # BLOCKING — waits for next 100Hz sample
qube.write_voltage(v)  # fast — clips to ±15V internally
qube.write_led([r,g,b])
qube.terminate()       # cleanup: voltage→0, LED→red, task stop, card close
```

After `read_outputs()`, fields available as numpy scalars:

- `motorPosition` (rad) — encoder counts × 2π/2048
- `motorSpeed` (rad/s)
- `pendulumPosition` (rad) — second encoder × 2π/2048
- `pendulumSpeed` (rad/s) — QubeServo3 only (channel 14001)
- `motorCurrent` (Amps) — numpy array[0], so use `float(qube.motorCurrent[0])`
- `amplifierFault`, `motorStallDetected`, `motorStallError` (digital flags)

**Key async constraint**: `read_outputs()` blocks for ~10ms (task-based I/O waits for next
hardware sample). All `QubeServo3` calls must be wrapped in `asyncio.to_thread()` so the
event loop is not blocked during hardware I/O.

---

## Files to Create (in order)

### 1. `pi_agent/config.py`

Reads environment variables from a `.env` file using `python-dotenv`. Also adds
`Q_libraries/python/` to `sys.path` **before** any hardware imports so `pal.*` is importable.

```python
import os, sys
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

# Add Q_libraries to path so `pal` and `hal` packages are importable
_Q_LIBS = Path(__file__).parent.parent / "Q_libraries" / "python"
if str(_Q_LIBS) not in sys.path:
    sys.path.insert(0, str(_Q_LIBS))

NODE_ID       = os.environ["NODE_ID"]         # e.g. "pi-node-01"
SERVER_URL    = os.environ["SERVER_URL"]      # e.g. "ws://192.168.1.100:8000"
HARDWARE_TYPE = os.environ["HARDWARE_TYPE"]   # e.g. "qube_servo3"
```

The `sys.path` manipulation happens at import time of `config.py`, which is always the
first import in every other module.

---

### 2. `pi_agent/hardware/base.py`

Abstract base — only `initialize()` and `cleanup()` are required. Hardware-specific methods
(set_voltage, read_outputs, etc.) live on each concrete subclass. Experiments import the
concrete type they need, so no polymorphic command interface is forced.

```python
from abc import ABC, abstractmethod

class HardwareDriver(ABC):
    hardware_type: str   # must match ExperimentPlugin.hardware_type

    @abstractmethod
    async def initialize(self): ...

    @abstractmethod
    async def cleanup(self): ...
```

---

### 3. `pi_agent/hardware/qube_servo3.py`

Wraps `QubeServo3` from the PAL library. All blocking SDK calls go through
`asyncio.to_thread()`.

```python
import asyncio
import float
from pi_agent.hardware.base import HardwareDriver
# pal is importable because config.py patched sys.path first
from pal.products.qube import QubeServo3 as _QubeServo3

class QubeServo3Driver(HardwareDriver):
    hardware_type = "qube_servo3"

    def __init__(self, frequency: int = 100):
        self._frequency = frequency
        self._qube: _QubeServo3 | None = None

    async def initialize(self):
        # Constructor opens the HIL card — run in thread to avoid blocking event loop
        self._qube = await asyncio.to_thread(
            _QubeServo3, hardware=1, frequency=self._frequency, readMode=1
        )

    async def read_outputs(self):
        """Block until next hardware sample (10ms at 100Hz), then update fields."""
        await asyncio.to_thread(self._qube.read_outputs)

    async def set_voltage(self, v: float):
        """Set motor voltage. SDK clips to ±15V. Fast call — no thread needed."""
        self._qube.write_voltage(v)

    async def set_led(self, r: float, g: float, b: float):
        self._qube.write_led([r, g, b])

    # Convenience properties — read AFTER calling read_outputs()
    @property
    def motor_position(self) -> float:  # radians
        return float(self._qube.motorPosition)

    @property
    def motor_speed(self) -> float:     # rad/s
        return float(self._qube.motorSpeed)

    @property
    def pendulum_position(self) -> float:  # radians
        return float(self._qube.pendulumPosition)

    @property
    def pendulum_speed(self) -> float:     # rad/s
        return float(self._qube.pendulumSpeed)

    @property
    def motor_current(self) -> float:   # Amps
        return float(self._qube.motorCurrent[0])

    @property
    def amplifier_fault(self) -> bool:
        return bool(self._qube.amplifierFault)

    async def cleanup(self):
        if self._qube is not None:
            await asyncio.to_thread(self._qube.terminate)
            self._qube = None
```

---

### 4. `pi_agent/experiments/base.py`

Abstract plugin. The `run()` method is an async generator — it yields data dicts at ~25Hz
until `stop()` sets a flag. The agent calls `run()` as an `asyncio.Task` and forwards each
yielded dict to the WS send queue.

```python
from abc import ABC, abstractmethod
from typing import AsyncGenerator

class ExperimentPlugin(ABC):
    name: str               # unique slug, e.g. "square_wave_tracking"
    display_name: str       # shown in UI
    hardware_type: str      # must match HardwareDriver.hardware_type
    data_channels: list[str]  # keys present in every data payload (for frontend plot)
    params_schema: dict     # drives dynamic UI form — see protocol.md for format

    @abstractmethod
    async def run(self, hardware, params: dict) -> AsyncGenerator[dict, None]: ...
    # Yields data point dicts at ~25Hz. Stops when _stop_event is set.
    # hardware is the concrete driver (e.g. QubeServo3Driver)

    @abstractmethod
    async def stop(self): ...
    # Sets an internal asyncio.Event to signal run() to exit cleanly
```

---

### 5. `pi_agent/experiments/__init__.py`

Auto-discovery: scans the package for all `ExperimentPlugin` subclasses at import time.
Experiments that fail to import (e.g. wrong hardware type on this Pi) are logged and skipped.

```python
import importlib, pkgutil, logging
from pi_agent.experiments.base import ExperimentPlugin

logger = logging.getLogger(__name__)
_registry: dict[str, type[ExperimentPlugin]] = {}

def _discover():
    for finder, name, _ in pkgutil.iter_modules(__path__):
        if name in ("base",):
            continue
        try:
            module = importlib.import_module(f"{__name__}.{name}")
            for attr in vars(module).values():
                if (isinstance(attr, type)
                        and issubclass(attr, ExperimentPlugin)
                        and attr is not ExperimentPlugin):
                    _registry[attr.name] = attr
                    logger.info("Loaded experiment: %s", attr.name)
        except Exception as e:
            logger.warning("Failed to load experiment %s: %s", name, e)

_discover()

def get_registry() -> dict[str, type[ExperimentPlugin]]:
    return dict(_registry)
```

---

### 6. `pi_agent/experiments/square_wave_tracking.py`

First experiment: PID motor angle tracking with a square-wave reference.

- 100Hz control loop (driven by `driver.read_outputs()` which blocks at hardware rate)
- Yields every 4th sample → 25Hz data stream to server
- Converts all angles to degrees for the data payload (more intuitive in the UI)

```python
import asyncio, time
from typing import AsyncGenerator
from pi_agent.experiments.base import ExperimentPlugin
from pi_agent.hardware.qube_servo3 import QubeServo3Driver

class SquareWaveTracking(ExperimentPlugin):
    name         = "square_wave_tracking"
    display_name = "Square Wave Angle Tracking"
    hardware_type = "qube_servo3"
    data_channels = [
        "angle_reference_deg", "angle_measured_deg",
        "control_voltage", "motor_current", "pendulum_position_deg"
    ]
    params_schema = {
        "angle_deg":  {"type": "float", "min": 0,   "max": 90, "default": 45,  "label": "Amplitude (deg)"},
        "period_sec": {"type": "float", "min": 0.5, "max": 30, "default": 4.0, "label": "Period (s)"},
        "kp":         {"type": "float", "min": 0,   "max": 50, "default": 10.0,"label": "Proportional Gain"},
        "ki":         {"type": "float", "min": 0,   "max": 10, "default": 1.0, "label": "Integral Gain"},
        "kd":         {"type": "float", "min": 0,   "max": 5,  "default": 0.1, "label": "Derivative Gain"},
    }

    def __init__(self):
        self._stop_event = asyncio.Event()

    async def run(self, hardware: QubeServo3Driver, params: dict) -> AsyncGenerator[dict, None]:
        self._stop_event.clear()
        RAD_TO_DEG = 180 / 3.14159265358979

        amplitude  = float(params.get("angle_deg",  45)) / RAD_TO_DEG  # convert to rad
        period     = float(params.get("period_sec", 4.0))
        kp = float(params.get("kp", 10.0))
        ki = float(params.get("ki",  1.0))
        kd = float(params.get("kd",  0.1))

        integral = 0.0
        prev_error = 0.0
        dt = 1.0 / 100   # 100Hz
        start_time = time.monotonic()
        sample_count = 0

        await hardware.set_led(0, 1, 0)  # green = running

        while not self._stop_event.is_set():
            await hardware.read_outputs()   # blocks ~10ms

            t = time.monotonic() - start_time
            # Square wave: positive half-period → +amplitude, negative → -amplitude
            reference = amplitude if (t % period) < (period / 2) else -amplitude
            measured = hardware.motor_position

            error = reference - measured
            integral += error * dt
            derivative = (error - prev_error) / dt
            voltage = kp * error + ki * integral + kd * derivative
            prev_error = error

            await hardware.set_voltage(voltage)

            sample_count += 1
            if sample_count % 4 == 0:  # 100Hz → 25Hz
                yield {
                    "timestamp":             t,
                    "angle_reference_deg":   reference * RAD_TO_DEG,
                    "angle_measured_deg":    measured  * RAD_TO_DEG,
                    "control_voltage":       voltage,
                    "motor_current":         hardware.motor_current,
                    "pendulum_position_deg": hardware.pendulum_position * RAD_TO_DEG,
                }

        await hardware.set_voltage(0)
        await hardware.set_led(1, 0, 0)  # red = stopped

    async def stop(self):
        self._stop_event.set()
```

---

### 7. `pi_agent/agent.py`

WebSocket client — the core of the Pi agent.

**Architecture**: one shared WS connection, three concurrent asyncio tasks:

- `_sender`: drains an outbound `asyncio.Queue`, serialises to JSON, sends
- `_heartbeat`: enqueues a heartbeat message every 5s
- `_receiver`: `async for` loop on inbound messages, dispatches commands

**Experiment lifecycle**:

- `cmd_start_experiment` → create `asyncio.Task` running an experiment generator loop
- Generator loop: `async for data_point in experiment.run(driver, params): send data`
- After each yield, also send `experiment_event: started` on first yield
- `cmd_stop_experiment` → call `experiment.stop()`, cancel task if needed

```python
import asyncio, json, logging, time
import websockets
from pi_agent import config   # side-effect: patches sys.path
from pi_agent.hardware.qube_servo3 import QubeServo3Driver
from pi_agent.experiments import get_registry

logger = logging.getLogger(__name__)

class PiAgent:
    def __init__(self):
        self._driver = QubeServo3Driver(frequency=100)
        self._registry = get_registry()
        self._send_q: asyncio.Queue = asyncio.Queue()
        self._experiment_task: asyncio.Task | None = None
        self._current_experiment = None

    async def run(self):
        url = f"{config.SERVER_URL}/ws/node/{config.NODE_ID}"
        logger.info("Connecting to %s", url)
        async with websockets.connect(url) as ws:
            self._ws = ws
            await self._send(self._build_register_msg())
            # Wait for ack
            ack = json.loads(await ws.recv())
            if ack.get("type") != "node_register_ack":
                raise RuntimeError(f"Expected ack, got: {ack}")
            logger.info("Registered with server")
            await self._driver.initialize()
            try:
                async with asyncio.TaskGroup() as tg:
                    tg.create_task(self._sender())
                    tg.create_task(self._heartbeat())
                    tg.create_task(self._receiver())
            finally:
                await self._driver.cleanup()

    async def _sender(self):
        while True:
            msg = await self._send_q.get()
            await self._ws.send(json.dumps(msg))

    async def _heartbeat(self):
        while True:
            await asyncio.sleep(5)
            await self._send_q.put({"type": "heartbeat",
                                    "node_id": config.NODE_ID,
                                    "timestamp": time.monotonic()})

    async def _receiver(self):
        async for raw in self._ws:
            msg = json.loads(raw)
            t = msg.get("type")
            if t == "cmd_start_experiment":
                await self._start_experiment(msg)
            elif t == "cmd_stop_experiment":
                await self._stop_experiment()

    async def _start_experiment(self, cmd: dict):
        await self._stop_experiment()   # stop any running experiment first
        name = cmd["experiment_name"]
        params = cmd.get("params", {})
        cls = self._registry.get(name)
        if cls is None:
            await self._send_q.put({"type": "experiment_event",
                                    "event": "error", "message": f"Unknown: {name}"})
            return
        self._current_experiment = cls()
        self._experiment_task = asyncio.create_task(
            self._run_experiment(self._current_experiment, params)
        )

    async def _run_experiment(self, experiment, params: dict):
        try:
            first = True
            async for data_point in experiment.run(self._driver, params):
                if first:
                    await self._send_q.put({"type": "experiment_event", "event": "started"})
                    first = False
                await self._send_q.put({"type": "experiment_data", "payload": data_point})
            await self._send_q.put({"type": "experiment_event", "event": "stopped"})
        except asyncio.CancelledError:
            await self._send_q.put({"type": "experiment_event", "event": "stopped"})
        except Exception as e:
            logger.exception("Experiment error")
            await self._send_q.put({"type": "experiment_event",
                                    "event": "error", "message": str(e)})

    async def _stop_experiment(self):
        if self._current_experiment is not None:
            await self._current_experiment.stop()
            self._current_experiment = None
        if self._experiment_task is not None:
            self._experiment_task.cancel()
            try:
                await self._experiment_task
            except asyncio.CancelledError:
                pass
            self._experiment_task = None

    async def _send(self, msg: dict):
        await self._ws.send(json.dumps(msg))

    def _build_register_msg(self) -> dict:
        from pi_agent.experiments import get_registry
        experiments = []
        for name, cls in get_registry().items():
            if cls.hardware_type == config.HARDWARE_TYPE:
                experiments.append({
                    "name": cls.name,
                    "display_name": cls.display_name,
                    "data_channels": cls.data_channels,
                    "params_schema": cls.params_schema,
                })
        return {
            "type": "node_register",
            "node_id": config.NODE_ID,
            "hardware_type": config.HARDWARE_TYPE,
            "supported_experiments": experiments,
        }
```

---

### 8. `pi_agent/video_streamer.py`

MJPEG HTTP server — runs in a daemon thread (not async). OpenCV is synchronous/blocking.
Bound to `0.0.0.0:8080` so it's reachable over LAN but will have no internet route.

```python
import threading, cv2, logging
from http.server import BaseHTTPRequestHandler, HTTPServer

logger = logging.getLogger(__name__)
_cap: cv2.VideoCapture | None = None
_lock = threading.Lock()
_latest_frame: bytes | None = None

def _capture_loop():
    global _latest_frame
    cap = cv2.VideoCapture(0)
    while cap.isOpened():
        ret, frame = cap.read()
        if ret:
            _, buf = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
            with _lock:
                _latest_frame = buf.tobytes()
    cap.release()

class _MJPEGHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header('Content-Type', 'multipart/x-mixed-replace; boundary=frame')
        self.end_headers()
        try:
            while True:
                with _lock:
                    frame = _latest_frame
                if frame:
                    self.wfile.write(
                        b'--frame\r\nContent-Type: image/jpeg\r\n\r\n' + frame + b'\r\n'
                    )
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, *args):
        pass   # suppress per-request logs

def start(port: int = 8080):
    threading.Thread(target=_capture_loop, daemon=True).start()
    server = HTTPServer(('0.0.0.0', port), _MJPEGHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    logger.info("MJPEG stream on port %d", port)
```

---

### 9. `pi_agent/main.py`

Entry point. Starts the video streamer, then runs the agent (reconnects on disconnect).

```python
import asyncio, logging
import pi_agent.config   # must be first — patches sys.path
from pi_agent.agent import PiAgent
from pi_agent import video_streamer

logging.basicConfig(level=logging.INFO,
                    format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)

async def main():
    video_streamer.start(port=8080)
    agent = PiAgent()
    while True:
        try:
            await agent.run()
        except Exception as e:
            logger.error("Agent disconnected: %s — reconnecting in 5s", e)
            await asyncio.sleep(5)

if __name__ == "__main__":
    asyncio.run(main())
```

---

### 10. `pi_agent/.env.example`

```env
# Unique identifier for this Pi node
NODE_ID=pi-node-01

# Lab Server WebSocket base URL (LAN only — never internet-facing)
SERVER_URL=ws://192.168.1.100:8000

# Hardware type — must match a HardwareDriver subclass hardware_type field
HARDWARE_TYPE=qube_servo3
```

---

### 11. Update `pi_agent/requirements.txt`

Add `python-dotenv`:

```
websockets>=12.0
opencv-python>=4.9.0
numpy>=1.26.0
python-dotenv>=1.0.0

# Installed separately on Raspberry Pi from Quanser's package source:
# quanser-sdk (provides quanser.hardware.HIL)
# Also add Q_libraries/python/ to PYTHONPATH or let config.py patch sys.path
```

---

## Testing Strategy

The Quanser SDK is only available on the real Pi with hardware attached. We test what we can
on the development machine:

**On dev Mac (no hardware):**

1. **Unit tests — service functions**: `config.py` loads correctly, `experiments/__init__.py`
   discovers `SquareWaveTracking`, `build_register_msg()` returns correct JSON shape
2. **Agent WS protocol test**: Start a minimal echo WS server, run agent in a subprocess,
   verify `node_register` message shape, inject `cmd_start_experiment`, confirm data messages
   arrive at expected ~25Hz rate (stub `read_outputs` to return fixed values)
3. **Experiment logic test** (with mocked driver): provide a fake `QubeServo3Driver` that
   returns fixed sensor values, run `SquareWaveTracking.run()` for 200ms, confirm data
   payload keys match `data_channels`, confirm output rate is ~25Hz

**On Pi with hardware (Phase 5):**

1. `python -m pi_agent.main` — verify it connects to server and registers
2. Server UI shows node with correct hardware type and experiment list
3. Request session, start experiment — verify real-time data in frontend
4. Video feed visible at `/stream/pi-node-01`

---

## Important Notes

- `config.py` import is the **first import** in every pi_agent module (or transitively via
  `pi_agent.hardware.qube_servo3` which imports from `pal.*`)
- All `QubeServo3` I/O calls that can block go through `asyncio.to_thread()`
- `write_voltage()` is fast and does NOT need threading
- The `stop()` → `_stop_event.set()` pattern ensures the experiment generator exits cleanly
  (after current `read_outputs()` returns) rather than being cancelled mid-sample
- `asyncio.TaskGroup` cancels all sibling tasks if any one raises — so if WS disconnects,
  the heartbeat/sender tasks also stop cleanly
- MJPEG server runs as daemon threads; it dies automatically if the main process exits
