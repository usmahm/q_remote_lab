import asyncio
import logging

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from auth.dependencies import get_current_user
from core import registry
from db.models import User

router = APIRouter(tags=["video"])
logger = logging.getLogger(__name__)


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
        # Connect to the Pi with a generous timeout so we don't hang
        # forever if the Pi is unreachable, but once streaming we stay
        # open indefinitely (timeout=None on the stream).
        
        # Flush headers immediately by yielding an empty byte.  Without
        # this Cloudflare's edge proxy holds the response open waiting
        # for enough data to accumulate, causing multi-second lag.
        yield b""
        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(connect=5.0, read=None, write=None, pool=None),
            ) as client:
                async with client.stream("GET", pi_url) as response:
                    # Small chunk size (1024) so Cloudflare forwards each
                    # partial frame quickly instead of buffering a full
                    # 4096-byte window.
                    async for chunk in response.aiter_bytes(chunk_size=1024):
                        yield chunk
        except httpx.ConnectError:
            logger.warning("Cannot reach Pi MJPEG server at %s", pi_url)
            # Yield a single empty byte so the response headers are sent
            # and the browser can display the error state instead of
            # hanging indefinitely.
            yield b""
            return
        except asyncio.CancelledError:
            # Browser closed the connection (e.g. navigated away or
            # img.src was revoked on component unmount). The async-with
            # blocks clean up the httpx client & stream automatically.
            logger.debug("Client disconnected from video stream for node %s", node_id)
            return

    return StreamingResponse(
        generate(),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={
            # Tell Cloudflare (and any intermediate proxy) this is a live
            # stream: never cache, never buffer, never re-encode frames.
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
