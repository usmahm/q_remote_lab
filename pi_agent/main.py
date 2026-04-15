"""Pi Agent entry point.

Start order:
1. Import config (patches sys.path for pal/hal libraries)
2. Start MJPEG video streamer (daemon threads — non-blocking)
3. Run the WebSocket agent in a reconnect loop

The reconnect loop means a transient server restart or network blip will not
kill the agent permanently — it retries every 5 seconds.

Run from the project root:
    python -m pi_agent.main
"""

import asyncio
import logging

import pi_agent.config  # noqa: F401 — must be first to patch sys.path
from pi_agent import video_streamer
from pi_agent.agent import PiAgent

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)


async def main():
    video_streamer.start(port=8080)
    agent = PiAgent()
    while True:
        try:
            await agent.run()
        except Exception as exc:
            logger.error("Agent disconnected (%s) — reconnecting in 5s", exc)
            await asyncio.sleep(5)


if __name__ == "__main__":
    asyncio.run(main())
