import asyncio
import json
import logging
import time

from fastapi import APIRouter, Request, WebSocket, WebSocketDisconnect

from core import registry, session_manager

router = APIRouter()
logger = logging.getLogger(__name__)


@router.websocket("/ws/node/{node_id}")
async def node_ws_endpoint(websocket: WebSocket, node_id: str, request: Request):
    await websocket.accept()

    # Wait up to 10s for the registration handshake
    try:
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


async def _dispatch(node_id: str, msg: dict) -> None:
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
