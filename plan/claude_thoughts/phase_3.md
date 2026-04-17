# Phase 3 — Lab Server Core (Node Registry, Sessions, WebSocket Bridge)

## Context

Phases 1 (auth) and 2 (Pi agent) are complete. Phase 3 wires them together: the Lab Server
must accept Pi WebSocket connections, accept authenticated browser connections, broker
experiment commands and data between them, expose REST endpoints for the frontend to discover
nodes, and proxy the Pi's MJPEG video stream.

---

## Architecture Overview

```
Browser  ←─── WS /ws/client/{node_id}?token=<jwt>  ──────────────────────┐
                                                                            │
Lab Server  ── NodeRegistry (connected Pis) ─── SessionManager (who owns   │
               what node) ─────────────────────── forwards data/commands   │
                                                                            │
Pi Node  ─────── WS /ws/node/{node_id}  ──────────────────────────────────┘
         ─────── HTTP :8080  ──── GET /stream/{node_id}  ───── Browser
```

**Session model**: connecting to `/ws/client/{node_id}` IS the session claim. One client
per node at a time; connecting when busy gets a JSON error + close(4003). Session released
on client disconnect.

**No Pi auth**: Pi connects from LAN. The Pi's LAN IP is extracted from `request.client.host`
at registration time — needed later for the MJPEG proxy.

---

## Files to Create / Modify (in order)

### 1. `server/core/registry.py`

Module-level dict — no class singleton needed. Stores `NodeInfo` dataclasses.

```python
import time
from dataclasses import dataclass, field
from fastapi import WebSocket

@dataclass
class NodeInfo:
    node_id:               str
    hardware_type:         str
    supported_experiments: list[dict]
    ip_address:            str
    websocket:             WebSocket
    last_seen:             float = field(default_factory=time.monotonic)
    status:                str   = "idle"   # "idle" | "in_use"

_nodes: dict[str, NodeInfo] = {}

def register(node_id: str, hardware_type: str, supported_experiments: list[dict],
             ip_address: str, websocket: WebSocket) -> None:
    _nodes[node_id] = NodeInfo(
        node_id=node_id, hardware_type=hardware_type,
        supported_experiments=supported_experiments,
        ip_address=ip_address, websocket=websocket,
    )

def unregister(node_id: str) -> None:
    _nodes.pop(node_id, None)

def get(node_id: str) -> NodeInfo | None:
    return _nodes.get(node_id)

def list_nodes() -> list[NodeInfo]:
    return list(_nodes.values())
```

---

### 2. `server/core/session_manager.py`

One session per node — claim returns False if already taken.

```python
from dataclasses import dataclass
from fastapi import WebSocket
from db.models import User

@dataclass
class Session:
    node_id:    str
    user_id:    int
    user_email: str
    client_ws:  WebSocket

_sessions: dict[str, Session] = {}

def claim(node_id: str, user: User, client_ws: WebSocket) -> bool:
    if node_id in _sessions:
        return False
    _sessions[node_id] = Session(
        node_id=node_id, user_id=user.id,
        user_email=user.email, client_ws=client_ws,
    )
    return True

def release(node_id: str) -> None:
    _sessions.pop(node_id, None)

def get_session(node_id: str) -> Session | None:
    return _sessions.get(node_id)
```

---

### 3. `server/api/ws_node.py`

Pi WebSocket handler. No auth. Waits for `node_register`, then dispatches inbound messages.

```python
import json, logging, time
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Request
from core import registry, session_manager

router = APIRouter()
logger = logging.getLogger(__name__)

@router.websocket("/ws/node/{node_id}")
async def node_ws_endpoint(websocket: WebSocket, node_id: str, request: Request):
    await websocket.accept()

    # Expect node_register as first message (10s timeout)
    try:
        import asyncio
        raw = await asyncio.wait_for(websocket.receive_text(), timeout=10.0)
    except asyncio.TimeoutError:
        await websocket.close(code=4000, reason="Registration timeout")
        return

    msg = json.loads(raw)
    if msg.get("type") != "node_register":
        await websocket.close(code=4000, reason="Expected node_register")
        return

    ip_address = request.client.host
    registry.register(
        node_id=node_id,
        hardware_type=msg["hardware_type"],
        supported_experiments=msg.get("supported_experiments", []),
        ip_address=ip_address,
        websocket=websocket,
    )
    await websocket.send_json({"type": "node_register_ack", "node_id": node_id})
    logger.info("Node registered: %s (%s) @ %s", node_id, msg["hardware_type"], ip_address)

    try:
        async for raw_msg in websocket.iter_text():
            await _dispatch(node_id, json.loads(raw_msg))
    except WebSocketDisconnect:
        pass
    finally:
        registry.unregister(node_id)
        session = session_manager.get_session(node_id)
        if session:
            try:
                await session.client_ws.send_json({"type": "node_disconnected"})
                await session.client_ws.close()
            except Exception:
                pass
            session_manager.release(node_id)
        logger.info("Node disconnected: %s", node_id)


async def _dispatch(node_id: str, msg: dict):
    t = msg.get("type")
    if t == "heartbeat":
        node = registry.get(node_id)
        if node:
            node.last_seen = time.monotonic()
    elif t in ("experiment_data", "experiment_event"):
        session = session_manager.get_session(node_id)
        if session:
            try:
                await session.client_ws.send_text(json.dumps(msg))
            except Exception:
                pass
```

---

### 4. `server/api/ws_client.py`

Browser WebSocket handler. JWT validated on connect; session auto-claimed.

```python
import json, logging
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query, Depends
from jose import JWTError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from auth.service import decode_token
from core import registry, session_manager
from db.database import get_db
from db.models import User

router = APIRouter()
logger = logging.getLogger(__name__)

@router.websocket("/ws/client/{node_id}")
async def client_ws_endpoint(
    websocket: WebSocket,
    node_id: str,
    token: str = Query(...),
    db: AsyncSession = Depends(get_db),
):
    await websocket.accept()

    # Validate JWT
    try:
        email = decode_token(token)
    except JWTError:
        await websocket.send_json({"type": "error", "message": "Invalid token"})
        await websocket.close(code=4001)
        return

    result = await db.execute(select(User).where(User.email == email))
    user = result.scalar_one_or_none()
    if not user:
        await websocket.send_json({"type": "error", "message": "User not found"})
        await websocket.close(code=4001)
        return

    node = registry.get(node_id)
    if not node:
        await websocket.send_json({"type": "error", "message": "Node not connected"})
        await websocket.close(code=4004)
        return

    if not session_manager.claim(node_id, user, websocket):
        await websocket.send_json({"type": "error", "message": "Node is busy"})
        await websocket.close(code=4003)
        return

    node.status = "in_use"
    await websocket.send_json({"type": "session_claimed", "node_id": node_id})
    logger.info("Session claimed: node=%s user=%s", node_id, user.email)

    try:
        async for raw_msg in websocket.iter_text():
            msg = json.loads(raw_msg)
            if msg.get("type") in ("cmd_start_experiment", "cmd_stop_experiment"):
                current_node = registry.get(node_id)
                if current_node:
                    await current_node.websocket.send_text(json.dumps(msg))
    except WebSocketDisconnect:
        pass
    finally:
        session_manager.release(node_id)
        current_node = registry.get(node_id)
        if current_node:
            current_node.status = "idle"
            # Tell the Pi to stop any running experiment
            try:
                await current_node.websocket.send_text(
                    json.dumps({"type": "cmd_stop_experiment"})
                )
            except Exception:
                pass
        logger.info("Session released: node=%s user=%s", node_id, user.email)
```

---

### 5. `server/api/rest.py`

Node discovery endpoints for the frontend.

```python
from fastapi import APIRouter, Depends, HTTPException
from auth.dependencies import get_current_user
from core import registry
from db.models import User

router = APIRouter(prefix="/api", tags=["nodes"])

@router.get("/nodes")
async def list_nodes(current_user: User = Depends(get_current_user)):
    return [
        {
            "node_id":      n.node_id,
            "hardware_type": n.hardware_type,
            "status":       n.status,
            "last_seen":    n.last_seen,
        }
        for n in registry.list_nodes()
    ]

@router.get("/nodes/{node_id}/experiments")
async def list_experiments(node_id: str, current_user: User = Depends(get_current_user)):
    node = registry.get(node_id)
    if not node:
        raise HTTPException(status_code=404, detail="Node not connected")
    return node.supported_experiments
```

---

### 6. `server/proxy/video_proxy.py`

Proxies the Pi's MJPEG stream to authenticated browsers. Uses httpx's streaming API so
the Lab Server doesn't buffer the full stream in memory.

```python
import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from auth.dependencies import get_current_user
from core import registry
from db.models import User

router = APIRouter(tags=["video"])

@router.get("/stream/{node_id}")
async def video_stream(
    node_id: str,
    current_user: User = Depends(get_current_user),
):
    node = registry.get(node_id)
    if not node:
        raise HTTPException(status_code=404, detail="Node not connected")

    pi_url = f"http://{node.ip_address}:8080"

    async def generate():
        async with httpx.AsyncClient(timeout=None) as client:
            async with client.stream("GET", pi_url) as response:
                async for chunk in response.aiter_bytes(chunk_size=4096):
                    yield chunk

    return StreamingResponse(
        generate(),
        media_type="multipart/x-mixed-replace; boundary=frame",
    )
```

---

### 7. Update `server/main.py`

Include all new routers and add `httpx` import. No other changes needed.

```python
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from auth.router import router as auth_router
from api.ws_node import router as ws_node_router
from api.ws_client import router as ws_client_router
from api.rest import router as rest_router
from proxy.video_proxy import router as video_router
from config import settings
from db.database import Base, engine

@asynccontextmanager
async def lifespan(app: FastAPI):
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield

app = FastAPI(title="Q Remote Lab", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(ws_node_router)
app.include_router(ws_client_router)
app.include_router(rest_router)
app.include_router(video_router)

@app.get("/api/health")
async def health():
    return {"status": "ok"}
```

---

## Critical Files to Modify

| File                             | Change                                 |
| -------------------------------- | -------------------------------------- |
| `server/main.py`                 | Add 4 new router includes              |
| `server/core/registry.py`        | Create (currently empty `__init__.py`) |
| `server/core/session_manager.py` | Create new                             |
| `server/api/ws_node.py`          | Create new                             |
| `server/api/ws_client.py`        | Create new                             |
| `server/api/rest.py`             | Create new                             |
| `server/proxy/video_proxy.py`    | Create new                             |

No changes to `server/auth/`, `server/db/`, or `server/config.py`.

---

## WebSocket Message Protocol Summary

| Direction       | Message type           | Payload                                  |
| --------------- | ---------------------- | ---------------------------------------- |
| Pi → Server     | `node_register`        | `hardware_type`, `supported_experiments` |
| Server → Pi     | `node_register_ack`    | `node_id`                                |
| Pi → Server     | `heartbeat`            | `node_id`, `timestamp`                   |
| Pi → Server     | `experiment_data`      | `payload: {timestamp, ...channels}`      |
| Pi → Server     | `experiment_event`     | `event: started\|stopped\|error`         |
| Server → Client | `session_claimed`      | `node_id`                                |
| Server → Client | `experiment_data`      | forwarded verbatim                       |
| Server → Client | `experiment_event`     | forwarded verbatim                       |
| Server → Client | `node_disconnected`    | —                                        |
| Server → Client | `error`                | `message`                                |
| Client → Server | `cmd_start_experiment` | `experiment_name`, `params`              |
| Client → Server | `cmd_stop_experiment`  | —                                        |
| Server → Pi     | `cmd_start_experiment` | forwarded verbatim                       |
| Server → Pi     | `cmd_stop_experiment`  | sent on client disconnect too            |

---

## Verification Plan

1. **Manual Pi mock**: run a small Python script that connects to `ws://localhost:8000/ws/node/test-node`
   and sends `node_register`, then heartbeats — verify `GET /api/nodes` returns the node.

2. **Browser mock**: connect to `ws://localhost:8000/ws/client/test-node?token=<jwt>` —
   verify `session_claimed` received; verify node status changes to `in_use` in `/api/nodes`.

3. **Data flow**: Pi mock sends `experiment_data` — verify browser mock receives it verbatim.

4. **Disconnect cleanup**: close Pi mock → browser mock should receive `node_disconnected`;
   close browser mock → Pi should receive `cmd_stop_experiment`.

5. **Busy node rejection**: two browser clients try to claim same node — second gets
   `{"type":"error","message":"Node is busy"}` and close(4003).

6. **Video proxy**: with Pi mock, `GET /stream/test-node?token=<jwt>` should attempt to
   connect to `http://{pi_ip}:8080` — verify 404 when node not in registry.
