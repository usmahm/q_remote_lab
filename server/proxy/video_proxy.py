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
