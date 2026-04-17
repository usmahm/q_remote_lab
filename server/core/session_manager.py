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
    """Claim exclusive access to a node. Returns False if already claimed."""
    if node_id in _sessions:
        return False
    _sessions[node_id] = Session(
        node_id=node_id,
        user_id=user.id,
        user_email=user.email,
        client_ws=client_ws,
    )
    return True


def release(node_id: str) -> None:
    _sessions.pop(node_id, None)


def get_session(node_id: str) -> Session | None:
    return _sessions.get(node_id)
