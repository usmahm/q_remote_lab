"""Pi Agent — WebSocket client that connects to the Lab Server.

Architecture: one shared WS connection, three concurrent asyncio tasks.
  _sender    — drains the outbound asyncio.Queue, serialises to JSON, sends
  _heartbeat — enqueues a heartbeat message every 5 seconds
  _receiver  — async-for loop on inbound messages, dispatches commands

Experiment lifecycle:
  cmd_start_experiment → create asyncio.Task running the experiment generator loop
  cmd_stop_experiment  → call experiment.stop(), cancel task

asyncio.TaskGroup is used so that if any task raises (e.g. WS disconnect),
all sibling tasks are also cancelled and the exception propagates to main.py,
which catches it and reconnects after a 5-second delay.
"""

import asyncio
import json
import logging
import time

import websockets

import pi_agent.config as config   # side-effect: patches sys.path for pal imports
from pi_agent.experiments import get_registry
from pi_agent.hardware import get_driver

logger = logging.getLogger(__name__)


class PiAgent:
    def __init__(self):
        self._driver = get_driver(config.HARDWARE_TYPE)
        self._registry = get_registry()
        self._send_q: asyncio.Queue = asyncio.Queue()
        self._experiment_task: asyncio.Task | None = None
        self._current_experiment = None
        self._ws = None

    # ------------------------------------------------------------------
    # Main entry point (called by main.py in a reconnect loop)
    # ------------------------------------------------------------------

    async def run(self):
        url = f"{config.SERVER_URL}/ws/node/{config.NODE_ID}"
        logger.info("Connecting to %s", url)

        async with websockets.connect(url) as ws:
            self._ws = ws

            # Register before starting concurrent tasks
            await ws.send(json.dumps(self._build_register_msg()))
            ack = json.loads(await ws.recv())
            if ack.get("type") != "node_register_ack":
                raise RuntimeError(f"Expected node_register_ack, got: {ack}")
            logger.info("Registered with server as %s", config.NODE_ID)

            await self._driver.initialize()
            try:
                async with asyncio.TaskGroup() as tg:
                    tg.create_task(self._sender())
                    tg.create_task(self._heartbeat())
                    tg.create_task(self._receiver())
            finally:
                # Always clean up hardware, even if WS drops unexpectedly
                await self._stop_experiment()
                await self._driver.cleanup()

    # ------------------------------------------------------------------
    # Concurrent tasks
    # ------------------------------------------------------------------

    async def _sender(self):
        """Drain the outbound queue and send JSON messages."""
        while True:
            msg = await self._send_q.get()
            await self._ws.send(json.dumps(msg))

    async def _heartbeat(self):
        """Enqueue a heartbeat message every 5 seconds."""
        while True:
            await asyncio.sleep(5)
            await self._send_q.put({
                "type":      "heartbeat",
                "node_id":   config.NODE_ID,
                "timestamp": time.monotonic(),
            })

    async def _receiver(self):
        """Receive inbound commands from the server."""
        async for raw in self._ws:
            msg = json.loads(raw)
            t = msg.get("type")
            if t == "cmd_start_experiment":
                await self._start_experiment(msg)
            elif t == "cmd_stop_experiment":
                await self._stop_experiment()
            else:
                logger.debug("Unhandled message type: %s", t)

    # ------------------------------------------------------------------
    # Experiment management
    # ------------------------------------------------------------------

    async def _start_experiment(self, cmd: dict):
        await self._stop_experiment()   # stop any currently running experiment

        name   = cmd.get("experiment_name", "")
        params = cmd.get("params", {})
        cls    = self._registry.get(name)

        if cls is None:
            logger.warning("Unknown experiment: %s", name)
            await self._send_q.put({
                "type":    "experiment_event",
                "event":   "error",
                "message": f"Unknown experiment: {name}",
            })
            return

        self._current_experiment = cls()
        self._experiment_task = asyncio.create_task(
            self._run_experiment(self._current_experiment, params),
            name=f"experiment:{name}",
        )
        logger.info("Started experiment: %s", name)

    async def _run_experiment(self, experiment, params: dict):
        try:
            first = True
            async for data_point in experiment.run(self._driver, params):
                if first:
                    await self._send_q.put({"type": "experiment_event", "event": "started"})
                    first = False
                await self._send_q.put({"type": "experiment_data", "payload": data_point})
            await self._send_q.put({"type": "experiment_event", "event": "stopped"})
        except asyncio.CancelledError:
            await self._send_q.put({"type": "experiment_event", "event": "stopped"})
        except Exception as exc:
            logger.exception("Experiment raised an error")
            await self._send_q.put({
                "type":    "experiment_event",
                "event":   "error",
                "message": str(exc),
            })

    async def _stop_experiment(self):
        if self._current_experiment is not None:
            await self._current_experiment.stop()
            self._current_experiment = None
        if self._experiment_task is not None and not self._experiment_task.done():
            self._experiment_task.cancel()
            try:
                await self._experiment_task
            except asyncio.CancelledError:
                pass
            self._experiment_task = None

    # ------------------------------------------------------------------
    # Registration message builder
    # ------------------------------------------------------------------

    def _build_register_msg(self) -> dict:
        experiments = [
            {
                "name":         cls.name,
                "display_name": cls.display_name,
                "data_channels": cls.data_channels,
                "params_schema": cls.params_schema,
            }
            for cls in self._registry.values()
            if cls.hardware_type == config.HARDWARE_TYPE
        ]
        return {
            "type":                  "node_register",
            "node_id":               config.NODE_ID,
            "hardware_type":         config.HARDWARE_TYPE,
            "supported_experiments": experiments,
        }
