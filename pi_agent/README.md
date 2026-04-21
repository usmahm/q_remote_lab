# Q Remote Lab — Pi Agent

The software that runs on the Raspberry Pi. It connects to the lab server over the local network, drives the attached hardware, executes experiment plugins, streams live sensor data back to the server, and serves an MJPEG video stream of the physical setup.

---

## Architecture

```
pi_agent/
├── main.py                        # Entry point — starts video + reconnect loop
├── agent.py                       # WebSocket client + experiment lifecycle
├── config.py                      # Env vars + sys.path patch for Quanser SDK
├── video_streamer.py              # MJPEG HTTP server on port 8080
├── requirements.txt
│
├── hardware/
│   ├── __init__.py                # Driver factory (get_driver)
│   ├── base.py                    # Abstract HardwareDriver
│   └── qube_servo3.py             # QUBE-Servo 3 driver (Quanser SDK wrapper)
│
└── experiments/
    ├── __init__.py                # Auto-discovery of ExperimentPlugin subclasses
    ├── base.py                    # Abstract ExperimentPlugin
    └── square_wave_tracking.py    # PID square-wave angle tracking experiment
```

### How it works

```
main.py
  │
  ├── video_streamer.start(port=8080)
  │     ├── Thread: cv2.VideoCapture loop → _latest_frame (shared, locked)
  │     └── Thread: HTTPServer → MJPEG stream on 0.0.0.0:8080
  │
  └── PiAgent.run()  (in a reconnect loop — retries every 5 s on failure)
        │
        ├── websockets.connect(SERVER_URL/ws/node/{NODE_ID})
        ├── send node_register → await node_register_ack
        ├── driver.initialize()    (opens hardware, starts control task)
        │
        └── asyncio.TaskGroup — three concurrent tasks:
              _sender      drain outbound Queue → ws.send
              _heartbeat   enqueue heartbeat every 5 s
              _receiver    async-for inbound → dispatch commands
                              cmd_start_experiment → create experiment Task
                              cmd_stop_experiment  → stop + cancel task
```

**Key design decisions:**

- `asyncio.TaskGroup` is used so that if any of the three tasks raises (e.g. WebSocket drops), all sibling tasks are cancelled and the exception propagates to `main.py`, which reconnects after 5 s. This keeps recovery automatic and explicit.
- Blocking SDK calls (`initialize`, `read_outputs`, `terminate`) are offloaded with `asyncio.to_thread()` so the event loop is never stalled during hardware I/O.
- The experiment plugin system uses auto-discovery: drop a `.py` file in `experiments/`, restart the agent. No registration step needed.
- The video streamer runs on daemon threads so it is automatically torn down when the main process exits.

---

## Prerequisites

- Raspberry Pi (3B+ or 4 recommended) running Raspberry Pi OS
- Python 3.11+
- Quanser hardware connected via USB
- Quanser SDK installed — the `Q_libraries/python/` directory must exist at the repo root (see [Quanser documentation](https://docs.quanser.com) for installation)
- A camera accessible as `/dev/video0` (USB webcam or Pi Camera Module with V4L2 driver loaded)
- Ethernet or Wi-Fi connection to the same network as the lab server

<!-- ### Pi Camera Module (CSI ribbon)

Add the appropriate overlay to `/boot/config.txt` and reboot:

```ini
# Camera Module v2 (IMX219)
dtoverlay=imx219

# Older Camera Module v1 (OV5647)
dtoverlay=bcm2835-v4l2
```

After reboot the camera will appear as `/dev/video0`. -->

---

## Setup

```bash
cd pi_agent
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

> **Note:** `opencv-python` wheels for ARM are large. On a Pi 4 this can take a few minutes. If `opencv-python` fails to build, try `opencv-python-headless` instead — the Pi agent never opens a display window.

### Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

| Variable        | Required | Default | Description                                                                                          |
| --------------- | -------- | ------- | ---------------------------------------------------------------------------------------------------- |
| `NODE_ID`       | Yes      | —       | Unique identifier for this node, e.g. `pi-lab-01`. Used in the WebSocket URL and all messages.       |
| `SERVER_URL`    | Yes      | —       | WebSocket base URL of the lab server, e.g. `ws://192.168.1.100:8000`. Must be reachable from the Pi. |
| `HARDWARE_TYPE` | Yes      | —       | Must match a registered driver. See [Hardware drivers](#hardware-drivers) for supported values.      |
| `VIDEO_DEVICE`  | No       | `0`     | Camera device index. `0` → `/dev/video0`.                                                            |

---

## Running

```bash
cd pi_agent
source .venv/bin/activate
python main.py
```

On successful startup you should see:

```
INFO  agent: Connecting to ws://192.168.1.100:8000/ws/node/pi-lab-01
INFO  agent: Registered with server as pi-lab-01
INFO  video_streamer: MJPEG stream on 0.0.0.0:8080 (device /dev/video0)
```

The agent will automatically reconnect if the server restarts or the network drops.

<!--
### Run as a systemd service (auto-start on boot)

Create `/etc/systemd/system/pi-agent.service`:

```ini
[Unit]
Description=Q Remote Lab Pi Agent
After=network-online.target
Wants=network-online.target

[Service]
User=pi
WorkingDirectory=/home/pi/q_remote_lab/pi_agent
ExecStart=/home/pi/q_remote_lab/pi_agent/.venv/bin/python main.py
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
```

Enable and start:

```bash
sudo systemctl daemon-reload
sudo systemctl enable pi-agent
sudo systemctl start pi-agent
sudo journalctl -u pi-agent -f   # follow logs
``` -->

---

## Hardware drivers

The driver system is designed to support multiple Quanser hardware platforms. Each driver subclasses `HardwareDriver`, declares a `hardware_type` string, and implements `initialize()` and `cleanup()`. The factory in `hardware/__init__.py` instantiates the correct driver based on the `HARDWARE_TYPE` env var.

### Supported hardware

| `HARDWARE_TYPE` | File                      | Status      |
| --------------- | ------------------------- | ----------- |
| `qube_servo3`   | `hardware/qube_servo3.py` | Implemented |
| `qube_aero`     | `hardware/qube_aero.py`   | Planned     |
| `qarm`          | `hardware/qarm.py`        | Planned     |

### QUBE-Servo 3 (`qube_servo3`)

Wraps `pal.products.qube.QubeServo3` from the Quanser SDK. All blocking SDK calls run via `asyncio.to_thread()`.

**Control outputs:**

| Method                                 | Description                               |
| -------------------------------------- | ----------------------------------------- |
| `await driver.set_voltage(v: float)`   | Apply motor voltage. SDK clips to ±15 V.  |
| `await driver.set_led(r, g, b: float)` | Set the RGB LED. Each channel is 0.0–1.0. |

**Sensor inputs** — call `await driver.read_outputs()` first to wait for the next 100 Hz hardware sample (~10 ms), then read the properties:

| Property               | Type    | Description                           |
| ---------------------- | ------- | ------------------------------------- |
| `motor_position`       | `float` | Motor shaft angle in radians          |
| `motor_speed`          | `float` | Motor shaft angular velocity in rad/s |
| `pendulum_position`    | `float` | Pendulum angle in radians             |
| `pendulum_speed`       | `float` | Pendulum angular velocity in rad/s    |
| `motor_current`        | `float` | Motor current in Amps                 |
| `amplifier_fault`      | `bool`  | Amplifier fault flag                  |
| `motor_stall_detected` | `bool`  | Stall detection flag                  |
| `motor_stall_error`    | `bool`  | Stall error flag                      |

### Adding a new driver

1. Create `hardware/<your_hardware>.py` — subclass `HardwareDriver`, set `hardware_type`, implement `initialize()`, `cleanup()`, and any hardware-specific control/sensor methods your experiments will use.
2. Register it in `hardware/__init__.py`'s `get_driver()` factory.
3. Set `HARDWARE_TYPE=<your_hardware>` in `.env`.

Experiments receive the concrete driver instance directly, so there is no forced common interface beyond `initialize` and `cleanup` — each experiment can call the specific methods of the hardware it targets.

---

## Experiments

Experiments are auto-discovered — every `ExperimentPlugin` subclass found in the `experiments/` package is registered automatically at startup. No registration step is needed.

The `params_schema` and `data_channels` defined on each experiment class are sent to the server during registration and used by the frontend to dynamically generate the parameter sliders and chart channels — no frontend changes are needed when adding a new experiment.

### Included experiment: Square Wave Angle Tracking

`experiments/square_wave_tracking.py` — PID controller that tracks a square-wave motor position reference on the QUBE-Servo 3.

- Control loop: 100 Hz (driven by `read_outputs()` hardware cadence)
- Data stream: downsampled to 25 Hz (every 4th sample)
- LED: green while running, red when stopped

**Parameters:**

| Parameter    | Range      | Default | Description           |
| ------------ | ---------- | ------- | --------------------- |
| `angle_deg`  | 0 – 90°    | 45°     | Square wave amplitude |
| `period_sec` | 0.5 – 30 s | 4 s     | Square wave period    |
| `kp`         | 0 – 50     | 10.0    | PID proportional gain |
| `ki`         | 0 – 10     | 1.0     | PID integral gain     |
| `kd`         | 0 – 5      | 0.1     | PID derivative gain   |

**Data channels:**

| Channel                 | Description                         |
| ----------------------- | ----------------------------------- |
| `timestamp`             | Seconds since experiment start      |
| `angle_reference_deg`   | Square wave reference in degrees    |
| `angle_measured_deg`    | Actual motor shaft angle in degrees |
| `control_voltage`       | PID output voltage applied to motor |
| `motor_current`         | Motor current in Amps               |
| `pendulum_position_deg` | Pendulum angle in degrees           |

### Adding a new experiment

1. Create `experiments/<your_experiment>.py`.
2. Subclass `ExperimentPlugin` and fill in the class attributes and methods:

```python
import asyncio
from experiments.base import ExperimentPlugin

class MyExperiment(ExperimentPlugin):
    name          = "my_experiment"           # unique slug — used in WS messages
    display_name  = "My Experiment"           # shown in the frontend UI
    hardware_type = "qube_servo3"             # must match the connected driver
    data_channels = ["channel_a", "channel_b"] # keys present in every yielded dict
    params_schema = {
        "my_param": {
            "type": "float",   # "float" or "int"
            "min": 0.0,
            "max": 10.0,
            "default": 5.0,
            "label": "My Param",  # label shown in the frontend slider
        }
    }

    def __init__(self):
        self._stop_event = asyncio.Event()

    async def run(self, hardware, params: dict):
        self._stop_event.clear()
        while not self._stop_event.is_set():
            await hardware.read_outputs()
            yield {
                "timestamp": ...,
                "channel_a": ...,
                "channel_b": ...,
            }

    async def stop(self):
        self._stop_event.set()
```

3. Restart the Pi agent — the experiment is discovered automatically and advertised to the server in the `node_register` message. The frontend will show it immediately with no changes required.

---

<details>
<summary><strong>WebSocket protocol reference</strong></summary>

The agent communicates with the lab server over a single persistent WebSocket connection at `{SERVER_URL}/ws/node/{NODE_ID}`.

### Handshake

Immediately after connecting, the agent must send a `node_register` message within 10 seconds or the server closes the connection with code `4000`.

**Agent → Server:**

```json
{
  "type": "node_register",
  "node_id": "pi-lab-01",
  "hardware_type": "qube_servo3",
  "supported_experiments": [
    {
      "name": "square_wave_tracking",
      "display_name": "Square Wave Angle Tracking",
      "data_channels": ["angle_reference_deg", "angle_measured_deg", "..."],
      "params_schema": {
        "angle_deg": {
          "type": "float",
          "min": 0,
          "max": 90,
          "default": 45,
          "label": "Amplitude (deg)"
        }
      }
    }
  ]
}
```

**Server → Agent:**

```json
{ "type": "node_register_ack", "node_id": "pi-lab-01" }
```

### Messages the agent sends (after registration)

| `type`             | When                    | Key fields                                                     |
| ------------------ | ----------------------- | -------------------------------------------------------------- |
| `heartbeat`        | Every 5 s               | `node_id`, `timestamp`                                         |
| `experiment_event` | On start / stop / error | `event: "started" \| "stopped" \| "error"`, optional `message` |
| `experiment_data`  | ~25 Hz while running    | `payload: { timestamp, <channel>: number, ... }`               |

**Example `experiment_data`:**

```json
{
  "type": "experiment_data",
  "payload": {
    "timestamp": 1.24,
    "angle_reference_deg": 45.0,
    "angle_measured_deg": 43.81,
    "control_voltage": 1.192,
    "motor_current": 0.083,
    "pendulum_position_deg": -0.57
  }
}
```

### Messages the agent receives

| `type`                 | Action                                                                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cmd_start_experiment` | Stop any running experiment, instantiate and start the named experiment with the provided params. Fields: `experiment_name` (string), `params` (object). |
| `cmd_stop_experiment`  | Stop the currently running experiment. No extra fields.                                                                                                  |

</details>
