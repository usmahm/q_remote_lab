import json
import logging

from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect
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
            try:
                await current_node.websocket.send_text(
                    json.dumps({"type": "cmd_stop_experiment"})
                )
            except Exception:
                pass
        logger.info("Session released: node=%s user=%s", node_id, user.email)
