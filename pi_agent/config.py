import os
import sys
from pathlib import Path

from dotenv import load_dotenv

load_dotenv()

# Add Q_libraries/python/ to sys.path so that `pal`, `hal`, etc. are importable.
# This must happen before any hardware module is imported.
_Q_LIBS = Path(__file__).parent.parent / "Q_libraries" / "python"
# _Q_LIBS = "/home/usmahm/Documents/Quanser/0_libraries/python"
if str(_Q_LIBS) not in sys.path:
    sys.path.insert(0, str(_Q_LIBS))

NODE_ID       = os.environ["NODE_ID"]
SERVER_URL    = os.environ["SERVER_URL"]       # e.g. "ws://192.168.1.100:8000"
HARDWARE_TYPE = os.environ["HARDWARE_TYPE"]    # e.g. "qube_servo3"
VIDEO_DEVICE  = int(os.environ.get("VIDEO_DEVICE", "0"))  # /dev/video0 by default
