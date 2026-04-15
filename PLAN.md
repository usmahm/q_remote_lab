# Q Remote Lab — Implementation Plan

## Context

Building a production-grade remote laboratory system starting with one Quanser QUBE-Servo 3 and one experiment, but architected from day one to support multiple robots (QUBE, QCar, QArm, QAero), multiple experiments per robot, and many concurrent users with real-time queue management. Every design decision is made for the full system.

## Security Model

```
Internet ──→ Lab Server (DMZ, auth enforced) ──→ LAN ──→ Pi nodes (air-gapped)
                        ↑
              Cloudflare Tunnel
           (or static IP in production)
```

Pi nodes are never directly internet-accessible. They only communicate with the Lab Server over Ethernet on the local network. The Lab Server is the sole security boundary — it validates all JWTs before any command reaches hardware.

---

## Tech Stack

| Layer         | Technology                                                    |
| ------------- | ------------------------------------------------------------- |
| Pi Agent      | Python (asyncio, websockets, OpenCV, Quanser HIL SDK)         |
| Lab Server    | Python + FastAPI + WebSockets (uvicorn)                       |
| Database      | PostgreSQL + SQLAlchemy async (asyncpg driver)                |
| Auth          | JWT (python-jose) + bcrypt password hashing                   |
| Public Access | Cloudflare Tunnel (prototype) → static IP/domain (production) |
| Frontend      | React + TypeScript + Vite + Recharts                          |
| Pi ↔ Server   | WebSockets over Ethernet (LAN only)                           |
| Video         | MJPEG from Pi, proxied through server to browser              |

---

## Directory Structure

```
q_remote_lab/
│
├── pi_agent/                          # Runs on each Raspberry Pi node
│   ├── main.py                        # Entry: reads config, starts agent
│   ├── agent.py                       # WS client, message router, experiment runner
│   ├── config.py                      # node_id, server LAN IP, hardware type
│   ├── video_streamer.py              # OpenCV MJPEG HTTP server (port 8080, LAN only)
│   │
│   ├── hardware/
│   │   ├── __init__.py
│   │   ├── base.py                    # Abstract HardwareDriver
│   │   ├── qube_servo3.py             # QUBE-Servo 3 (Quanser HIL SDK)
│   │   ├── qcar.py                    # (future) QCar stub
│   │   ├── qarm.py                    # (future) QArm stub
│   │   └── qaero.py                   # (future) QAero stub
│   │
│   ├── experiments/
│   │   ├── __init__.py                # Auto-discovery via importlib/pkgutil
│   │   ├── base.py                    # Abstract ExperimentPlugin
│   │   └── square_wave_tracking.py   # First experiment: PID angle tracking
│   │
│   └── requirements.txt              # websockets, opencv-python, numpy, quanser-sdk
│
├── server/                            # Runs on Lab Server (lab PC)
│   ├── main.py                        # FastAPI app, router assembly, CORS
│   ├── config.py                      # JWT secret, DB URL, CORS origins, server port
│   │
│   ├── db/
│   │   ├── __init__.py
│   │   ├── database.py                # Async SQLAlchemy engine, session factory
│   │   └── models.py                  # User ORM model
│   │
│   ├── auth/
│   │   ├── __init__.py
│   │   ├── schemas.py                 # Pydantic: RegisterRequest, LoginRequest, TokenResponse
│   │   ├── service.py                 # hash_password, verify_password, create_token, decode_token
│   │   └── router.py                  # POST /api/auth/register, POST /api/auth/login
│   │
│   ├── core/
│   │   ├── __init__.py
│   │   ├── registry.py                # HardwareRegistry: Pi nodes, capabilities, WS refs
│   │   └── session_manager.py         # Per-node asyncio.Queue + session ownership
│   │
│   ├── api/
│   │   ├── __init__.py
│   │   ├── rest.py                    # GET /api/nodes, GET /api/nodes/{id}/experiments
│   │   ├── ws_node.py                 # WS /ws/node/{node_id}  (Pi, LAN, no auth)
│   │   └── ws_client.py               # WS /ws/client?token=<jwt>  (browser, JWT required)
│   │
│   ├── proxy/
│   │   ├── __init__.py
│   │   └── video_proxy.py             # GET /stream/{node_id}  (JWT required)
│   │                                  # httpx pulls MJPEG from Pi LAN IP, StreamingResponse
│   └── requirements.txt              # fastapi, uvicorn, sqlalchemy[asyncio], asyncpg,
│                                      # python-jose, bcrypt, httpx, pydantic
│
├── frontend/
│   ├── package.json
│   └── src/
│       ├── main.tsx
│       ├── App.tsx                    # Routes: /login, /register, /lab
│       │
│       ├── api/
│       │   ├── authClient.ts          # POST /api/auth/login, /register
│       │   ├── restClient.ts          # Axios wrapper, injects JWT header
│       │   └── labSocket.ts           # WS singleton, ?token=<jwt>
│       │
│       ├── store/
│       │   ├── authStore.ts           # Zustand: user info, JWT (localStorage)
│       │   └── labStore.ts            # Zustand: nodes, session, 500-pt ring buffer
│       │
│       ├── types/
│       │   └── messages.ts            # TS types for all WS messages
│       │
│       └── components/
│           ├── auth/
│           │   ├── LoginPage.tsx
│           │   └── RegisterPage.tsx
│           └── lab/
│               ├── NodeSelector.tsx
│               │   # Grid of hardware node cards.
│               │   # Each card: node ID, hardware type (with icon), status badge
│               │   # (idle/busy/offline), experiment count. Works with 1 or 20 nodes.
│               │
│               ├── ExperimentSelector.tsx
│               │   # Shows all experiments available for selected node.
│               │   # Displays experiment name + description. Designed for many experiments.
│               │
│               ├── ExperimentControls.tsx
│               │   # Dynamically renders a form from experiment's params_schema.
│               │   # Number inputs with min/max/default. No hardcoded fields.
│               │   # Works for any experiment on any hardware type.
│               │
│               ├── DataPlot.tsx
│               │   # Generic real-time plot (not QUBE-specific).
│               │   # Renders any set of time-series channels from experiment data payload.
│               │   # Experiment's data_channels defines what series to display.
│               │   # Recharts LineChart, 30s rolling window.
│               │
│               ├── VideoFeed.tsx
│               │   # <img src="/stream/{node_id}"> MJPEG display.
│               │   # Shows offline placeholder if stream unavailable.
│               │
│               ├── SessionStatus.tsx
│               │   # "Waiting in queue (position 3)" or "You have control"
│               │   # Release session button.
│               │
│               └── LabPage.tsx
│                   # Two-column layout: left = video + session status,
│                   # right = node selector + experiment selector + controls + plot
│
├── shared/
│   └── protocol.md                    # WS message schema — source of truth
│
└── tests/
      ├── test_auth.py
    ├── test_registry.py
    ├── test_session_manager.py
    ├── test_experiment_loader.py
    └── test_ws_integration.py
```

---

## Database Schema

```sql
CREATE TABLE users (
    id            SERIAL PRIMARY KEY,
    name          TEXT NOT NULL,
    email         TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TIMESTAMPTZ DEFAULT NOW()
);
```

PostgreSQL from the start — concurrent users require it. SQLAlchemy async abstracts the DB; switching to a managed PostgreSQL instance later requires only changing `DATABASE_URL` in `config.py`.

---

## Authentication Flow

```
Register:  POST /api/auth/register  { name, email, password }  →  201 Created
Login:     POST /api/auth/login     { email, password }        →  { access_token, token_type }

Token payload: { sub: user_email, exp: now + 24h }
```

- All REST endpoints except `/api/auth/*` require `Authorization: Bearer <token>`
- WebSocket: `ws://server/ws/client?token=<jwt>` (validated on handshake)
- Video proxy: JWT in `Authorization` header
- Pi WebSocket `/ws/node/{node_id}`: **no auth** — Pi is trusted LAN device

---

## WebSocket Message Protocol (→ shared/protocol.md)

### Pi → Server

```json
{ "type": "node_register",
  "node_id": "pi-node-01",
  "hardware_type": "qube_servo3",
  "supported_experiments": [{
    "name": "square_wave_tracking",
    "display_name": "Square Wave Angle Tracking",
    "data_channels": ["angle_reference", "angle_measured", "control_voltage",
                      "motor_current", "pendulum_position"],
    "params_schema": {
      "angle_deg":  { "type": "float", "min": 0,   "max": 180, "default": 45,  "label": "Amplitude (deg)" },
      "period_sec": { "type": "float", "min": 0.5, "max": 30,  "default": 4,   "label": "Period (s)" },
      "kp":         { "type": "float", "min": 0,   "max": 50,  "default": 10,  "label": "Proportional Gain" }
    }
  }]
}

{ "type": "experiment_data",
  "payload": { "timestamp": 1234.5, "angle_measured": 44.7,
               "angle_reference": 45.0, "control_voltage": 1.23,
               "motor_current": 0.31, "pendulum_position": 0.0 }}

{ "type": "experiment_event", "event": "started|stopped|error", "message": "" }

{ "type": "heartbeat", "timestamp": 1234.5 }
```

Note: `data_channels` tells the frontend which keys to plot — making `DataPlot.tsx` hardware-agnostic.

### Server → Pi

```json
{ "type": "node_register_ack", "status": "accepted" }
{ "type": "cmd_start_experiment",
  "experiment_name": "square_wave_tracking",
  "session_id": "sess-abc",
  "params": { "angle_deg": 45.0, "period_sec": 4.0, "kp": 10.0 }}
{ "type": "cmd_stop_experiment", "session_id": "sess-abc" }
```

### Server → Browser

```json
{ "type": "node_list", "nodes": [{
    "node_id": "pi-node-01",
    "hardware_type": "qube_servo3",
    "status": "idle|busy|offline",
    "supported_experiments": [{ "name": "...", "display_name": "...",
      "data_channels": [...], "params_schema": {...} }]
}]}
{ "type": "session_assigned", "session_id": "sess-abc",
  "node_id": "pi-node-01", "queue_position": 0 }
{ "type": "queue_update", "queue_position": 2 }
{ "type": "experiment_data", "node_id": "pi-node-01",
  "payload": { "timestamp": 0.0, "angle_measured": 44.7,
               "angle_reference": 45.0, "control_voltage": 1.23,
               "motor_current": 0.31, "pendulum_position": 0.0 }}
{ "type": "experiment_event", "event": "started|stopped|error", "message": "" }
```

### Browser → Server

```json
{ "type": "request_session",     "node_id": "pi-node-01" }
{ "type": "cmd_start_experiment", "session_id": "sess-abc",
  "experiment_name": "square_wave_tracking", "params": { ... }}
{ "type": "cmd_stop_experiment",  "session_id": "sess-abc" }
{ "type": "release_session",      "session_id": "sess-abc" }
```

---

## Key Interfaces

### HardwareDriver (pi_agent/hardware/base.py)

```python
class HardwareDriver(ABC):
    hardware_type: str   # e.g. "qube_servo3" — must match ExperimentPlugin.hardware_type

    @abstractmethod
    async def initialize(self): ...

    @abstractmethod
    async def cleanup(self): ...
```

Only `initialize` and `cleanup` are required on the base class. Hardware-specific control
methods (`set_voltage`, `set_joint_positions`, etc.) are defined on each concrete subclass.
Experiments are always paired with a known hardware type, so `square_wave_tracking.py`
receives a `QubeServo3Driver` and calls `driver.set_voltage()` directly — no need to force
a common voltage interface that would not fit QArm's position-control model.

**QubeServo3Driver concrete interface:**

```python
async def initialize(self): ...       # opens HIL card, sets board options, starts read task
async def set_voltage(self, v: float): ...  # clips to ±15V (SDK clips internally too)
async def read_outputs(self): ...     # populates all sensor fields below
async def cleanup(self): ...          # voltage→0, LED→red, stops task, closes card

# Sensor fields populated after read_outputs():
motorPosition: float        # radians  (encoder_counts × 2π/2048)
motorSpeed: float           # rad/s    (from tachometer channel 14000)
pendulumPosition: float     # radians  (second encoder)
pendulumSpeed: float        # rad/s    (channel 14001, hardware mode only)
motorCurrent: float         # Amps     (analog channel 0)
amplifierFault: bool
motorStallDetected: bool
motorStallError: bool
```

**QArmDriver concrete interface (future):**

```python
async def initialize(self): ...
async def set_joint_positions(self, phi: np.ndarray, gripper: float): ...
# phi: 4-element array of joint angles in radians [base, shoulder, elbow, wrist]
# gripper: 0.1 (open) → 0.9 (closed)
async def read_outputs(self): ...
async def cleanup(self): ...

# Sensor fields:
measJointPosition: np.ndarray    # radians, shape (5,) — joints 0-3 + gripper
measJointSpeed: np.ndarray       # rad/s
measJointCurrent: np.ndarray     # Amps
measJointTemperature: np.ndarray # °C
```

### ExperimentPlugin (pi_agent/experiments/base.py)

```python
class ExperimentPlugin(ABC):
    name: str               # unique slug
    display_name: str       # shown in UI
    hardware_type: str      # must match HardwareDriver.hardware_type
    data_channels: list[str]  # keys present in each data payload (for plot)
    params_schema: dict     # drives dynamic UI form generation

    @abstractmethod
    async def run(
        self, hardware: HardwareDriver, params: dict
    ) -> AsyncGenerator[dict, None]: ...   # yields data point dicts at ~25Hz

    @abstractmethod
    async def stop(self): ...
```

### Auto-Discovery (pi_agent/experiments/**init**.py)

`pkgutil.iter_modules` + `importlib` scans the package, collects all `ExperimentPlugin` subclasses. Each import wrapped in `try/except` with clear log on failure. Returns `dict[str, type[ExperimentPlugin]]`. **Adding an experiment = drop a `.py` file, restart Pi agent.**

---

## REST Endpoints

```
POST /api/auth/register          { name, email, password }  →  201
POST /api/auth/login             { email, password }        →  { access_token }

GET  /api/nodes                            →  [NodeInfo]       [JWT required]
GET  /api/nodes/{node_id}/experiments      →  [ExperimentInfo] [JWT required]
GET  /api/health                           →  ok (no auth)

WS   /ws/node/{node_id}          Pi connects (LAN, no auth)
WS   /ws/client?token=<jwt>      Browser connects (JWT required)

GET  /stream/{node_id}           MJPEG relay                [JWT required]
```

---

## Implementation Phases

### Phase 0 — Scaffold (Day 1)

- Create full directory tree with empty `__init__.py` files
- Create `requirements.txt` files for pi_agent and server
- Init Vite + React + TypeScript frontend
- Write `shared/protocol.md`
- Set up Python virtual env + install deps
- Set up local PostgreSQL + create DB

### Phase 1 — Authentication (Days 2–3)

Build order:

1. `db/database.py` — async SQLAlchemy engine (`asyncpg`), `get_db` FastAPI dependency
2. `db/models.py` — `User` ORM model: `id`, `name`, `email`, `password_hash`, `created_at`
3. `auth/service.py` — `hash_password`, `verify_password`, `create_access_token`, `decode_token`
4. `auth/schemas.py` — Pydantic request/response models
5. `auth/router.py` — `/register` and `/login` endpoints
6. JWT `get_current_user` dependency — validates token from `Authorization` header or `?token=` query param

**Test:** `tests/test_auth.py` — register user, login, get token, use on protected route, reject bad token, reject unknown user.

### Phase 2 — Pi Agent (Days 4–6)

Build order:

1. `hardware/base.py` — abstract `HardwareDriver` with only `initialize()` and `cleanup()`
2. `hardware/qube_servo3.py` — wraps `pal.products.qube.QubeServo3`:
   - Card type: `"qube_servo3_usb"`, opened via Quanser HIL SDK (`from quanser.hardware import HIL`)
   - Board options: `deadband_compensation=0.3;pwm_en=0;enc0_velocity=3.0;enc1_velocity=3.0;min_diode_compensation=0.3;max_diode_compensation=1.5`
   - Task-based I/O at 100Hz (`readMode=1, frequency=100`)
   - `set_voltage(v)` → SDK clips to ±15V; `read_outputs()` → populates all sensor fields
   - Encoder resolution: 2048 counts/revolution → `motorPosition = counts × 2π/2048` (radians)
   - Available data (all free from one `read_outputs()` call): motor position, motor speed,
     pendulum position, pendulum speed, motor current, amplifier fault, stall flags
   - `cleanup()` → voltage→0, LED→red, amplifier disable, task stop, card close
   - `pal` is not a pip package — `Q_libraries/python/` must be on `sys.path` at startup
3. `experiments/base.py` — abstract `ExperimentPlugin`
4. `experiments/__init__.py` — auto-discovery with error-safe imports
5. `experiments/square_wave_tracking.py` — PID controller, square-wave reference,
   100Hz control loop internally, yields every 4th sample (25Hz) over WS.
   Data payload: `angle_measured`, `angle_reference`, `control_voltage`, `motor_current`, `pendulum_position`
6. `agent.py` — WS client to Lab Server LAN IP; `node_register`, receive `cmd_*`, run experiment as `asyncio.Task`, stream data, heartbeat every 5s
7. `video_streamer.py` — OpenCV captures USB camera, serves MJPEG on `0.0.0.0:8080` (LAN only — no route to internet)
8. `main.py` + `config.py` — `config.py` sets `SERVER_URL` (LAN IP), `NODE_ID`, `HARDWARE_TYPE`, and adds `Q_libraries/python/` to `sys.path`

**Test:** Minimal Python WS echo server. Connect Pi agent, verify registration JSON, manually send `cmd_start_experiment`, confirm 5-channel data stream at ~25Hz.

### Phase 3 — Lab Server (Days 7–10)

Build order:

1. `core/registry.py` — `HardwareRegistry`: stores `{node_id: NodeRecord(capabilities, status, ws, pi_ip)}`. `register_node`, `unregister_node`, `list_nodes`, `get_node`.
2. `core/session_manager.py` — per-node `asyncio.Queue`. `request_session(user, node_id) → session_id`, `release_session(session_id)`, `validate_ownership(session_id, user)`. On release: dequeue next user, send `session_assigned` to their WS.
3. `api/ws_node.py` — Pi WS endpoint: await `node_register`, call `registry.register_node`, then loop receiving `experiment_data` / `experiment_event` / `heartbeat` and fan out to owning session's client WS.
4. `api/ws_client.py` — Browser WS endpoint: validate JWT on connect, send `node_list`, handle `request_session` / `cmd_*` / `release_session`. On WS close: auto `release_session` + `cmd_stop_experiment` to Pi (hardware safety).
5. `api/rest.py` — thin wrappers over registry (all JWT-protected).
6. `proxy/video_proxy.py` — `httpx.AsyncClient` streams `http://{pi_ip}:8080` → `StreamingResponse(media_type="multipart/x-mixed-replace; boundary=frame")`.
7. `main.py` — assemble all routers, CORS (allow Cloudflare Tunnel origin + localhost dev).

**Test:** `tests/test_ws_integration.py` — create test user in DB, login for JWT, Python WS simulate Pi node + browser client. Verify: session grant, command routing, queue ordering, disconnect auto-stop.

### Phase 4 — React Frontend (Days 11–15)

Build order:

1. `types/messages.ts` — TS interfaces for every protocol message
2. `store/authStore.ts` — Zustand: JWT in localStorage, `login()`, `logout()`, `isAuthenticated`
3. `api/authClient.ts` — typed `register()`, `login()`
4. `api/restClient.ts` — Axios instance, auto-inject `Authorization: Bearer` header
5. `api/labSocket.ts` — WS singleton, connects to `/ws/client?token=<jwt>`. Typed `on(type, handler)`. Auto-reconnect.
6. `store/labStore.ts` — Zustand: `nodes[]`, `selectedNodeId`, `sessionStatus`, `activeExperiment`, `dataBuffer` (500-point ring buffer keyed by channel name)
7. `components/auth/LoginPage.tsx` + `RegisterPage.tsx`
8. `components/lab/NodeSelector.tsx` — grid of node cards. Each card: hardware type icon, node ID, status badge (idle/busy/offline), experiment count. Handles 1–N nodes without layout changes.
9. `components/lab/ExperimentSelector.tsx` — list of experiments for selected node. Handles 1–N experiments.
10. `components/lab/ExperimentControls.tsx` — fully dynamic form from `params_schema`. No QUBE-specific code. Number inputs with labels, min/max, defaults. Start/Stop buttons.
11. `components/lab/DataPlot.tsx` — generic Recharts `LineChart`. Reads `data_channels` from selected experiment. Renders one line per channel (auto-color). 30s rolling window. No hardcoded channel names.
12. `components/lab/VideoFeed.tsx` — `<img src="/stream/{node_id}">`. Offline placeholder on error.
13. `components/lab/SessionStatus.tsx` + `LabPage.tsx` — two-column layout.

### Phase 5 — Integration + Deployment (Days 16–17)

1. Full stack with real hardware (Pi → Server → Frontend)
2. Set up Cloudflare Tunnel: `cloudflared tunnel --url http://localhost:8000`
3. Test from external network (phone on mobile data)
4. Multi-user queue test: two browser accounts, same node, verify promotion on release
5. Multi-experiment test: add `step_response.py` to Pi, verify auto-appears in UI without server restart
6. PID tuning on real QUBE-Servo 3

---

## Extensibility Contracts

**Add a new robot type (e.g., QArm on a second Pi):**

1. `pi_agent/hardware/qarm.py` — subclasses `HardwareDriver` with `hardware_type = "qarm"`;
   wraps `pal.products.qarm.QArm`; uses `set_joint_positions(phi, gripper)` not `set_voltage`
2. `pi_agent/experiments/qarm_joint_control.py` with `hardware_type = "qarm"`;
   sends target joint angles, reads `measJointPosition` / `measJointSpeed` / `measJointCurrent`
3. Set `HARDWARE_TYPE=qarm` in that Pi's `config.py`, start the agent
   → Server and frontend require **zero changes** — new node auto-appears in node list

**Add a new experiment to existing hardware:**

1. `pi_agent/experiments/step_response.py` with `hardware_type = "qube_servo3"`
2. Restart Pi agent
   → Frontend automatically shows it in the experiment dropdown

**Why the frontend works for all robot types:**

- `NodeSelector` renders from dynamic `hardware_type` string (not hardcoded)
- `ExperimentSelector` renders from `supported_experiments[]`
- `ExperimentControls` renders from `params_schema` dict (no hardcoded fields)
- `DataPlot` renders from `data_channels[]` (no hardcoded series)

---

## Critical Technical Notes

- **Pi never touches internet**: `config.py` sets `SERVER_URL` to Lab Server LAN IP. Video server binds to LAN interface only.
- **Session safety**: `session_manager.validate_ownership()` called server-side before every `cmd_*` forward. Only the session holder can command hardware.
- **Auto-stop on disconnect**: `ws_client.py` `finally` block always calls `release_session()` → triggers `cmd_stop_experiment` to Pi.
- **25Hz WS stream**: PID runs at 100Hz internally (`QubeServo3(frequency=100)`); every 4th point sent over WS. Frontend ring buffer capped at 500 points.
- **Cloudflare Tunnel**: single command `cloudflared tunnel --url http://localhost:8000`. No code changes to upgrade to static IP.
- **PostgreSQL upgrade**: change `DATABASE_URL` env var only. SQLAlchemy handles the rest.
- **PAL library path**: `Q_libraries/python/pal/` is not a pip-installable package. `pi_agent/config.py` appends `Q_libraries/python/` to `sys.path` before any hardware imports. This path is the same regardless of which Pi node, since all Pis have the same directory layout.
- **Quanser HIL SDK**: `quanser.hardware` is Quanser's proprietary SDK installed separately on each Pi from Quanser's package source (not PyPI). Listed in `pi_agent/requirements.txt` as a comment with install instructions.
- **Encoder resolution**: 2048 counts/revolution for both motor and pendulum encoders on QUBE-Servo 3. `motorPosition = counts × 2π/2048` radians.
- **QUBE board-specific options** (baked into `QubeServo3Driver.initialize()`): `deadband_compensation=0.3;pwm_en=0;enc0_velocity=3.0;enc1_velocity=3.0;min_diode_compensation=0.3;max_diode_compensation=1.5`. Do not change unless you understand the hardware implications.
- **HardwareDriver ↔ ExperimentPlugin contract**: base class only enforces `initialize()` and `cleanup()`. Hardware-specific methods live on subclasses. Experiments are always paired by `hardware_type` — a QUBE experiment receives a `QubeServo3Driver` and uses `set_voltage()`; a QArm experiment receives a `QArmDriver` and uses `set_joint_positions()`. No common command interface is forced.
- **QArm is position-controlled**: unlike QUBE (voltage → torque → angle), QArm accepts target joint angles in radians with internal trajectory generation. Future `qarm.py` driver uses `read_write_std(phiCMD, gprCMD, baseLED)` from `pal.products.qarm.QArm`.

---

## Verification Checklist

- [ ] `POST /api/auth/register` creates user, `POST /api/auth/login` returns JWT
- [ ] Protected endpoints reject requests without valid JWT
- [ ] Pi registers → node appears in `GET /api/nodes` with `hardware_type` + experiments
- [ ] Browser connects with JWT → receives `node_list`
- [ ] User requests session → `session_assigned` with `queue_position: 0`
- [ ] Start experiment → data plots update in real-time on frontend
- [ ] Video feed displays via `/stream/{node_id}`
- [ ] Stop experiment → hardware stops, `experiment_event: stopped` received
- [ ] Browser tab close → Pi auto-stopped, session released
- [ ] Second user queues → promoted when first releases
- [ ] New experiment `.py` dropped on Pi + restart → auto-appears in UI (no server change)
- [ ] Second Pi (different hardware type) → separate node, independently controllable
- [ ] Accessible from external network via Cloudflare Tunnel URL
