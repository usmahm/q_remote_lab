# Q Remote Lab

A remote laboratory platform that lets students operate real physical hardware experiments from a browser. A Raspberry Pi connected to the hardware streams sensor data and video to a central server, which brokers authenticated sessions so that one user at a time can control each device.

---

## System overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        LOCAL NETWORK (LAN)                      │
│                                                                 │
│   ┌─────────────────┐   WebSocket        ┌──────────────────┐  │
│   │   Pi Agent      │ ──/ws/node/{id}──► │                  │  │
│   │                 │                    │   Lab Server     │  │
│   │  • Hardware     │   MJPEG stream     │   (FastAPI)      │  │
│   │  • Experiments  │ ──/stream/{id}───► │                  │  │
│   │  • Video        │                    │  • Auth (JWT)    │  │
│   └─────────────────┘                    │  • Node registry │  │
│                                          │  • Session mgmt  │  │
└──────────────────────────────────────────│  • WS bridge     │──┘
                                           │  • Video proxy   │
                              ┌────────────│                  │
                              │            └──────────────────┘
                    INTERNET  │
                              ▼
                   ┌─────────────────┐
                   │    Browser      │
                   │   (React SPA)   │
                   │                 │
                   │  • Login / auth │
                   │  • Node select  │
                   │  • Experiment   │
                   │    controls     │
                   │  • Live chart   │
                   │  • Video feed   │
                   └─────────────────┘
```

The Pi agent and the server communicate **on the local network only** — the Pi never has a public internet address. The server is the single internet-facing endpoint. Browsers connect to the server over HTTPS/WSS (or plain HTTP/WS on a LAN).

---

## Components

| Component | Directory | README |
|---|---|---|
| Lab Server | [`server/`](server/) | [server/README.md](server/README.md) |
| Pi Agent | [`pi_agent/`](pi_agent/) | [pi_agent/README.md](pi_agent/README.md) |
| Frontend | [`frontend/`](frontend/) | [frontend/README.md](frontend/README.md) |

---

## How the components connect

### 1. Pi agent → Server

The Pi agent opens a persistent WebSocket to `/ws/node/{node_id}` on the server. After the handshake the server knows the node's hardware type, supported experiments, and LAN IP address. The Pi then streams heartbeats, experiment events, and sensor data over this connection.

No authentication is required for this connection — network isolation (the Pi is only reachable on the LAN) is the security boundary.

### 2. Browser → Server (REST)

The frontend calls `GET /api/nodes` every 5 seconds to discover which nodes are online and their status (`idle` / `in_use`). When a node is selected it calls `GET /api/nodes/{id}/experiments` to fetch the list of available experiments and their parameter schemas.

All REST calls require a JWT in the `Authorization: Bearer` header, obtained at login via `POST /api/auth/login`.

### 3. Browser → Server (WebSocket)

Connecting to `/ws/client/{node_id}?token=<jwt>` both authenticates the browser and claims exclusive control of the node. Only one browser session can hold a node at a time. The server relays:

- **Browser → Pi**: `cmd_start_experiment`, `cmd_stop_experiment`
- **Pi → Browser**: `experiment_data` (sensor readings at ~25 Hz), `experiment_event` (started / stopped / error)

### 4. Video stream

The Pi runs a local MJPEG HTTP server on port 8080 (LAN only). The lab server proxies it to the browser at `GET /stream/{node_id}?token=<jwt>`. The browser displays it with a plain `<img>` tag — no WebSocket or media player needed.

---

## Quick start

### 1. Start the server

```bash
cd server
cp .env.example .env     # fill in DATABASE_URL and JWT_SECRET
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

→ See [server/README.md](server/README.md) for full configuration details.

### 2. Start the Pi agent

```bash
cd pi_agent
cp .env.example .env     # set NODE_ID, SERVER_URL, HARDWARE_TYPE
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python main.py
```

→ See [pi_agent/README.md](pi_agent/README.md) for hardware setup and experiment authoring.

### 3. Start the frontend

```bash
cd frontend
cp .env.example .env     # set VITE_API_URL and VITE_WS_URL to the server address
npm install
npm run dev
```

Open `http://localhost:5173`, register an account, and select the connected node.

→ See [frontend/README.md](frontend/README.md) for full environment and architecture details.

---

## Repository structure

```
q_remote_lab/
├── server/          # FastAPI backend
├── pi_agent/        # Raspberry Pi hardware agent
├── frontend/        # React web application
├── Q_libraries/     # Quanser SDK (not tracked in git — install separately)
├── shared/          # Shared utilities (if any)
└── tests/           # Integration tests
```
