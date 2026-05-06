"""MJPEG video streamer.

Captures frames from the camera device and serves them as an MJPEG stream on
port 8080 (LAN only — the Pi has no internet route). The Lab Server proxies
this stream to authenticated browsers via GET /stream/{node_id}.

Device selection:
  cv2.VideoCapture(index) opens /dev/video{index} on Linux.
  - USB webcams enumerate automatically as /dev/video0, /dev/video1, etc.
  - Pi Camera Module (CSI ribbon cable) also appears as /dev/video0 once the
    V4L2 driver is loaded (dtoverlay=imx219 in /boot/config.txt).
  Set VIDEO_DEVICE in .env to change the device (default 0).

Both the capture loop and the HTTP server run as daemon threads so they
terminate automatically when the main process exits.
"""

import logging
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import cv2

import config as cfg

logger = logging.getLogger(__name__)

_lock: threading.Lock = threading.Lock()
_latest_frame: bytes | None = None


def _capture_loop(device_index: int) -> None:
    global _latest_frame
    cap = cv2.VideoCapture(device_index)
    if not cap.isOpened():
        logger.error("Cannot open video device /dev/video%d", device_index)
        return
    logger.info("Video capture started on /dev/video%d", device_index)
    while cap.isOpened():
        ret, frame = cap.read()
        if ret:
            success, encoded_img = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
            if success:
                with _lock:
                    _latest_frame = encoded_img.tobytes()
    cap.release()
    logger.warning("Video capture ended for /dev/video%d", device_index)


class _MJPEGHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=frame")
        self.end_headers()
        try:
            while True:
                with _lock:
                    frame = _latest_frame
                if frame:
                    self.wfile.write(
                        b"--frame\r\n"
                        b"Content-Type: image/jpeg\r\n\r\n"
                        + frame
                        + b"\r\n"
                    )
        except (BrokenPipeError, ConnectionResetError):
            pass  # client disconnected

    def log_message(self, *args):
        pass  # suppress per-request access logs


def start(port: int = 8080) -> None:
    """Start the capture loop and MJPEG HTTP server in daemon threads."""
    device = cfg.VIDEO_DEVICE
    threading.Thread(target=_capture_loop, args=(device,), daemon=True).start()
    server = ThreadingHTTPServer(("0.0.0.0", port), _MJPEGHandler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    logger.info("MJPEG stream on 0.0.0.0:%d (device /dev/video%d)", port, device)
