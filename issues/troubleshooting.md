# Troubleshooting Log

Known issues encountered during development, their root causes, and the fixes applied.

---

## 1. MJPEG Stream — Only One Viewer at a Time

**Date:** May 2026  
**Affected files:**

- `pi_agent/video_streamer.py`
- `server/proxy/video_proxy.py`

### Symptom

When browser A was watching the live MJPEG video stream, browser B could not
connect to the same stream. Browser B's `<img>` tag would either show nothing
or spin indefinitely.

### Root Cause

The Pi agent's MJPEG HTTP server used `http.server.HTTPServer`, which is
**single-threaded**. The request handler's `do_GET` method runs an infinite
`while True` loop pushing MJPEG frames to the client. While one client is
being served, the server thread is stuck in that loop and **never returns to
`accept()` new connections**.

A second browser's request (proxied through the lab server) tries to open a
TCP connection to the Pi's `:8080`, but the Pi never accepts it.

### Fix

Changed `HTTPServer` → `ThreadingHTTPServer` in `pi_agent/video_streamer.py`.
`ThreadingHTTPServer` (Python 3.7+) spawns a new thread per request, so the
main server thread returns immediately to accept the next connection.

**Changed lines:** Two lines in `pi_agent/video_streamer.py`:

- Import: `from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer`
- Server: `server = ThreadingHTTPServer(("0.0.0.0", port), _MJPEGHandler)`

### Why This Is Safe

- The frame buffer (`_latest_frame`) is already protected by a `threading.Lock`,
  so concurrent readers are thread-safe.
- The server proxy and frontend already support concurrent viewers natively.

---

## 2. MJPEG Stream Stays Open After Releasing Node

**Date:** May 2026  
**Affected files:**

- `frontend/src/components/lab/VideoFeed.tsx`
- `server/proxy/video_proxy.py`

### Symptom

When a user clicked **Release** in the sidebar to release a lab node, the
WebSocket session was properly released and the `<img>` element disappeared
from the DOM, but the MJPEG HTTP connection remained open in the browser's
Network tab. Server resources (and Pi bandwidth) were leaked until the
connection eventually timed out.

### Root Cause

Browsers do **not reliably abort** an `<img>` element's HTTP connection when
React unmounts the component. For streaming content (`multipart/x-mixed-replace`),
the browser often keeps the TCP connection alive even after the `<img>` is
removed from the DOM. Simply taking the element out of the DOM does not signal
to the browser's network layer that the resource should be cancelled.

### Fix — Part A: Frontend (`VideoFeed.tsx`)

The first attempt used `imgRef.current` inside the cleanup closure with an empty
dependency array `[]`. This **did not work** because `imgRef.current` was `null`
by the time React invoked the cleanup — the ref had already been detached.

**Working approach:** Capture the DOM element in a local variable at effect
*setup* time, then use that captured reference in the cleanup. This guarantees
the cleanup always holds a live reference to the element.

```tsx
const imgRef = useRef<HTMLImageElement>(null);

useEffect(() => {
    // Capture the DOM element NOW, while it's guaranteed to exist.
    const currentImgRef = imgRef.current;

    if (currentImgRef) {
        // Set src imperatively so the browser starts streaming.
        currentImgRef.src = `${VITE_API_URL}/stream/${nodeId}?token=${token}`;
    }

    return () => {
        if (currentImgRef) {
            // Uses the captured reference — never null in cleanup.
            currentImgRef.src = "";
        }
    };
}, [nodeId, token]);
```

**Why the old approach failed:**
```tsx
// BROKEN — reads ref at cleanup time, when it's already null.
useEffect(() => {
    return () => {
        if (imgRef.current) {   // ❌ null — no-op
            imgRef.current.src = "";
        }
    };
}, []);
```

Key differences from the broken approach:

| Aspect | Old (broken) | New (working) |
|---|---|---|
| Ref read timing | At cleanup time | At effect setup time (captured in local var) |
| Deps array | `[]` — cleanup only on unmount | `[nodeId, token]` — cleanup on dep change AND unmount |
| Src setting | JSX attribute only | Imperative in effect body |

### Fix — Part B: Server (`video_proxy.py`)

Added explicit error handling in the proxy's async generator:

- `httpx.ConnectError` — caught when the Pi is unreachable at connect time
  (with a 5s connect timeout instead of hanging indefinitely).
- `asyncio.CancelledError` — caught when the browser abruptly disconnects.
  Python's `async with` protocol **automatically** runs `__aexit__` on the
  httpx client and stream (closing upstream connections) before the exception
  reaches our handler, even without the `except` block. The `except` is there
  for clean logging and to prevent Starlette from logging a spurious warning.

```python
async def generate():
    try:
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(connect=5.0, read=None, write=None, pool=None),
        ) as client:
            async with client.stream("GET", pi_url) as response:
                async for chunk in response.aiter_bytes(chunk_size=4096):
                    yield chunk
    except httpx.ConnectError:
        logger.warning("Cannot reach Pi MJPEG server at %s", pi_url)
        return
    except asyncio.CancelledError:
        logger.debug("Client disconnected from video stream for node %s", node_id)
        return
```

### The Full Release Chain (After Fix)

```
User clicks Release
  → labSocket.disconnect()          (WebSocket closed)
  → setSelectedNodeId(null)         (state → re-render)
  → VideoFeed unmounts
  → useEffect cleanup fires
  → currentImgRef.src = ''          (captured DOM ref — always valid)
  → Browser aborts HTTP connection to proxy
  → Server proxy detects disconnect
  → httpx stream to Pi is closed    (Pi handler thread exits cleanly)
  → All resources released ✓
```
