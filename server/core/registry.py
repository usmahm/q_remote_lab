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
    status:                str   = "idle"  # "idle" | "in_use"


_nodes: dict[str, NodeInfo] = {}


def register(
    node_id: str,
    hardware_type: str,
    supported_experiments: list[dict],
    ip_address: str,
    websocket: WebSocket,
) -> None:
    _nodes[node_id] = NodeInfo(
        node_id=node_id,
        hardware_type=hardware_type,
        supported_experiments=supported_experiments,
        ip_address=ip_address,
        websocket=websocket,
    )


def unregister(node_id: str) -> None:
    _nodes.pop(node_id, None)


def get(node_id: str) -> NodeInfo | None:
    return _nodes.get(node_id)


def list_nodes() -> list[NodeInfo]:
    return list(_nodes.values())
