# Q Remote Lab — Server

The FastAPI backend that sits between the Pi hardware nodes and the browser frontend. It handles user authentication, tracks which nodes are online, brokers exclusive sessions between a user and a node, relays experiment commands and data in real time, and proxies the MJPEG video stream.

---

## Architecture

```
server/
├── main.py                  # App factory, CORS, router registration, DB init
├── config.py                # Settings loaded from .env (pydantic-settings)
├── requirements.txt
│
├── auth/                    # JWT authentication
│   ├── router.py            # POST /api/auth/register, /login, /refresh
│   ├── service.py           # bcrypt hashing, JWT encode/decode
│   ├── schemas.py           # Pydantic request/response models
│   └── dependencies.py      # get_current_user dependency (header + query token)
│
├── db/                      # Database
│   ├── database.py          # Async SQLAlchemy engine + session factory
│   └── models.py            # User ORM model
│
├── core/                    # In-memory runtime state
│   ├── registry.py          # Connected node registry (node_id → NodeInfo)
│   └── session_manager.py   # Exclusive user↔node session ownership
│
├── api/                     # Endpoints
│   ├── rest.py              # GET /api/nodes, /api/nodes/{id}/experiments
│   ├── ws_node.py           # WS /ws/node/{node_id}  (Pi agent connects here)
│   └── ws_client.py         # WS /ws/client/{node_id} (browser connects here)
│
└── proxy/
    └── video_proxy.py       # GET /stream/{node_id} — MJPEG proxy from Pi
```

### Request / data flow

```
Pi agent  ──WS──►  /ws/node/{node_id}
                        │ registers, sends heartbeat + experiment_data
                        ▼
                   core/registry  ◄──── core/session_manager
                        │
Browser ──WS──►  /ws/client/{node_id}?token=...
                        │ claims session, sends commands, receives data
                        ▼
Browser ──HTTP►  /api/nodes              (node discovery)
Browser ──HTTP►  /stream/{node_id}       (MJPEG video, auth via ?token=)
```

**Key design decisions:**

- Node state (`registry`) and session state (`session_manager`) are in-memory Python dicts. The server is single-process; if you restart, nodes must reconnect.
- A session is exclusive: only one browser client can control a node at a time. Attempting to connect to a busy node returns WS close code `4003`.
- `get_current_user` accepts the JWT from both the `Authorization: Bearer` header and a `?token=` query parameter — the latter is required for browser `<img>` tags (video feed) and WebSocket connections which cannot set headers.

---

## Setup

### Prerequisites

- Python 3.11+
- PostgreSQL (local or hosted, e.g. [Neon](https://neon.tech))

### Install dependencies

```bash
cd server
python -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

### Configure environment

Copy the example file and fill in the values:

```bash
cp .env.example .env
```

| Variable | Required | Default | Description |
|---|---|---|---|
| `DATABASE_URL` | Yes | — | PostgreSQL connection string. Must use the `asyncpg` driver: `postgresql+asyncpg://user:pass@host/db` |
| `DB_USE_SSL` | No | `false` | Set to `true` when the host requires TLS (e.g. Neon) |
| `JWT_SECRET` | Yes | — | Random 32-byte hex string. Generate with: `python -c "import secrets; print(secrets.token_hex(32))"` |
| `JWT_ALGORITHM` | No | `HS256` | JWT signing algorithm |
| `JWT_EXPIRE_HOURS` | No | `24` | Token lifetime in hours |
| `CORS_ORIGINS` | No | `["http://localhost:5173"]` | Allowed CORS origins (JSON array) |

### Database

Tables are created automatically on first startup from the SQLAlchemy models. This is fine for development. For production, migrate to Alembic.

---

## Running

```bash
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

The `--host 0.0.0.0` flag is required so the Pi agent can reach the server over the local network. Remove `--reload` in production.

Health check:

```bash
curl http://localhost:8000/api/health
# {"status":"ok"}
```

---

<details>
<summary><strong>API Reference</strong></summary>

### Authentication

All REST endpoints and the client WebSocket require a valid JWT. The token is issued at login and accepted as:
- **Header**: `Authorization: Bearer <token>`
- **Query param**: `?token=<token>` (used by WebSocket and video stream)

---

#### `POST /api/auth/register`

Create a new user account.

**Request body**
```json
{ "name": "Alice", "email": "alice@example.com", "password": "secret123" }
```

**Response `201`**
```json
{ "id": 1, "name": "Alice", "email": "alice@example.com" }
```

**Errors**: `400` if the email is already registered.

---

#### `POST /api/auth/login`

Exchange credentials for a JWT.

**Request body**
```json
{ "email": "alice@example.com", "password": "secret123" }
```

**Response `200`**
```json
{ "access_token": "<jwt>", "token_type": "bearer" }
```

**Errors**: `401` for invalid credentials.

---

#### `POST /api/auth/refresh`

Exchange a still-valid token for a new one with a fresh expiry. Send the current token as a Bearer header.

**Response `200`**: same shape as `/login`.

---

### Nodes

#### `GET /api/nodes`

List all currently connected hardware nodes. Requires auth.

**Response `200`**
```json
[
  {
    "node_id": "pi-lab-01",
    "hardware_type": "raspberry-pi-4",
    "status": "idle",
    "last_seen": 12345.678
  }
]
```

`status` is `"idle"` or `"in_use"`. `last_seen` is a monotonic timestamp (seconds since server start) updated on each heartbeat.

---

#### `GET /api/nodes/{node_id}/experiments`

List the experiments supported by a specific node. Requires auth.

**Response `200`** — array of experiment objects as reported by the Pi agent's `node_register` message:
```json
[
  {
    "name": "pendulum",
    "display_name": "Pendulum",
    "data_channels": ["angle", "velocity"],
    "params_schema": {
      "amplitude": { "type": "float", "min": 0.1, "max": 2.0, "default": 1.0, "label": "Amplitude" }
    }
  }
]
```

**Errors**: `404` if the node is not connected.

---

### Video stream

#### `GET /stream/{node_id}`

Proxies the MJPEG stream from the Pi's camera server (port `8080`). Requires auth via `?token=` query parameter (browser `<img>` tags cannot set headers).

```
GET /stream/pi-lab-01?token=<jwt>
Content-Type: multipart/x-mixed-replace; boundary=frame
```

**Errors**: `404` if the node is not connected.

---

### WebSocket — Node endpoint

#### `WS /ws/node/{node_id}`

Used by the Pi agent to register with the server and stream experiment data.

**Handshake (node → server, must be sent within 10 s of connecting):**
```json
{
  "type": "node_register",
  "hardware_type": "raspberry-pi-4",
  "supported_experiments": [ { ... } ]
}
```

**Handshake acknowledgement (server → node):**
```json
{ "type": "node_register_ack", "node_id": "pi-lab-01" }
```

**Messages the node sends after registration:**

| `type` | Description |
|---|---|
| `heartbeat` | Sent periodically to update `last_seen`. No extra fields required. |
| `experiment_data` | Real-time sensor data. Must include a `payload` object with numeric channel values and a `timestamp` field (seconds). Forwarded to the active browser client. |
| `experiment_event` | Experiment lifecycle events. Must include `event: "started" \| "stopped" \| "error"` and an optional `message`. Forwarded to the active browser client. |

**Messages the node receives:**

| `type` | Description |
|---|---|
| `cmd_start_experiment` | Includes `experiment_name` (string) and `params` (object). Sent when the browser starts an experiment. |
| `cmd_stop_experiment` | No extra fields. Sent when the browser stops an experiment or disconnects. |

**Close codes:**

| Code | Reason |
|---|---|
| `4000` | No `node_register` received within 10 s, or unexpected message type |

---

### WebSocket — Client endpoint

#### `WS /ws/client/{node_id}?token=<jwt>`

Used by the browser to claim a session on a node and exchange messages in real time. The JWT is passed as a query parameter.

**Messages the client receives:**

| `type` | Description |
|---|---|
| `session_claimed` | Sent immediately after a successful claim. Includes `node_id`. |
| `experiment_data` | Forwarded from the node. Contains `payload: Record<string, number>`. |
| `experiment_event` | Forwarded from the node. Contains `event` and optional `message`. |
| `node_disconnected` | Sent if the Pi agent disconnects while the session is active. |
| `error` | Includes `message`. Sent before closing on auth or claim failure. |

**Messages the client sends:**

| `type` | Description |
|---|---|
| `cmd_start_experiment` | Forwarded to the node. Must include `experiment_name` and `params`. |
| `cmd_stop_experiment` | Forwarded to the node. No extra fields. |

**Close codes:**

| Code | Reason |
|---|---|
| `4001` | Invalid or expired JWT, or user not found |
| `4003` | Node is already claimed by another user |
| `4004` | Node is not connected |

</details>

---

## Connecting to other components

| Component | How it connects |
|---|---|
| **Pi agent** | Connects to `ws://<server-ip>:8000/ws/node/<node-id>` over the local network (Ethernet or LAN). No auth required — network isolation is the security boundary. |
| **Frontend (dev)** | Connects directly using `VITE_API_URL` and `VITE_WS_URL` env vars pointing to `http://<server-ip>:8000`. |
| **Frontend (prod)** | Sits behind the same reverse proxy/tunnel; the frontend and server share a host so relative paths work. |

The server must be reachable by both the Pi agent (on the local network) and the browser (over the internet or LAN). In local-only setups, `--host 0.0.0.0` is sufficient. For remote access, use a Cloudflare Tunnel or similar.
