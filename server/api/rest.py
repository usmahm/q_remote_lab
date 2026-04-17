from fastapi import APIRouter, Depends, HTTPException

from auth.dependencies import get_current_user
from core import registry
from db.models import User

router = APIRouter(prefix="/api", tags=["nodes"])


@router.get("/nodes")
async def list_nodes(current_user: User = Depends(get_current_user)):
    return [
        {
            "node_id":       n.node_id,
            "hardware_type": n.hardware_type,
            "status":        n.status,
            "last_seen":     n.last_seen,
        }
        for n in registry.list_nodes()
    ]


@router.get("/nodes/{node_id}/experiments")
async def list_experiments(node_id: str, current_user: User = Depends(get_current_user)):
    node = registry.get(node_id)
    if not node:
        raise HTTPException(status_code=404, detail="Node not connected")
    return node.supported_experiments
