# Q Remote Lab — WebSocket Message Protocol

This file is the **source of truth** for all WebSocket message schemas exchanged between the three system layers. Both the Pi agent and the Lab Server must honour these contracts exactly. The frontend TypeScript types in `frontend/src/types/messages.ts` must mirror this document.

---

## Connections

| Endpoint | Who connects | Auth |
|---|---|---|
| `WS /ws/node/{node_id}` | Raspberry Pi node | None (trusted LAN) |
| `WS /ws/client?token=<jwt>` | Browser client | JWT query param |

---

## Pi → Server Messages

### `node_register`
First message sent by Pi after WebSocket connection is established. Declares hardware type and all supported experiments with their full parameter schemas.

```json
{
  "type": "node_register",
  "node_id": "pi-node-01",
  "hardware_type": "qube_servo3",
  "supported_experiments": [
    {
      "name": "square_wave_tracking",
      "display_name": "Square Wave Angle Tracking",
      "description": "Drives the servo to track a square wave reference signal using a proportional controller.",
      "data_channels": ["angle_reference", "angle_measured", "control_voltage"],
      "params_schema": {
        "angle_deg": {
          "type": "float",
          "min": 0,
          "max": 180,
          "default": 45,
          "label": "Amplitude (deg)"
        },
        "period_sec": {
          "type": "float",
          "min": 0.5,
          "max": 30,
          "default": 4,
          "label": "Period (s)"
        },
        "kp": {
          "type": "float",
          "min": 0,
          "max": 50,
          "default": 10,
          "label": "Proportional Gain"
        }
      }
    }
  ]
}
```

**Notes:**
- `data_channels`: the exact keys that will appear in `experiment_data.payload`. The frontend uses this list to know which series to plot — no hardcoded channel names anywhere.
- `params_schema`: drives the dynamic parameter form in the UI. Each key maps to an input field with min/max/default constraints.

---

### `experiment_data`
Sent continuously while an experiment is running. Rate: ~25 Hz (experiment runs at 100 Hz internally; every 4th sample is sent).

```json
{
  "type": "experiment_data",
  "payload": {
    "timestamp": 1742512800.123,
    "angle_measured": 44.7,
    "angle_reference": 45.0,
    "control_voltage": 1.23
  }
}
```

**Notes:**
- `timestamp`: Unix time in seconds (float), from Pi's system clock.
- All keys in `payload` must match the `data_channels` declared at registration.

---

### `experiment_event`
Sent when an experiment transitions state.

```json
{
  "type": "experiment_event",
  "event": "started",
  "message": ""
}
```

| `event` value | Meaning |
|---|---|
| `started` | Experiment is now running |
| `stopped` | Experiment stopped cleanly |
| `error` | Experiment stopped due to an error |

---

### `heartbeat`
Sent every 5 seconds by the Pi agent to confirm it is alive.

```json
{
  "type": "heartbeat",
  "node_id": "pi-node-01",
  "timestamp": 1742512800.0
}
```

---

## Server → Pi Messages

### `node_register_ack`
Sent immediately after a valid `node_register` is received.

```json
{
  "type": "node_register_ack",
  "status": "accepted"
}
```

---

### `cmd_start_experiment`
Sent when an authenticated user with an active session requests to start an experiment.

```json
{
  "type": "cmd_start_experiment",
  "experiment_name": "square_wave_tracking",
  "session_id": "sess-abc123",
  "params": {
    "angle_deg": 45.0,
    "period_sec": 4.0,
    "kp": 10.0
  }
}
```

**Notes:**
- Server validates session ownership before sending this. Pi should not receive this unless a valid session owns it.
- If an experiment is already running, Pi should stop it before starting the new one.

---

### `cmd_stop_experiment`
Sent when the session owner requests a stop, or when the server detects a browser disconnect.

```json
{
  "type": "cmd_stop_experiment",
  "session_id": "sess-abc123"
}
```

---

## Server → Browser Messages

### `node_list`
Sent immediately after browser WebSocket connects. Also sent whenever a node joins or leaves.

```json
{
  "type": "node_list",
  "nodes": [
    {
      "node_id": "pi-node-01",
      "hardware_type": "qube_servo3",
      "status": "idle",
      "supported_experiments": [
        {
          "name": "square_wave_tracking",
          "display_name": "Square Wave Angle Tracking",
          "description": "...",
          "data_channels": ["angle_reference", "angle_measured", "control_voltage"],
          "params_schema": { ... }
        }
      ]
    }
  ]
}
```

| `status` value | Meaning |
|---|---|
| `idle` | Node connected, no active session |
| `busy` | Node has an active session (may be running an experiment) |
| `offline` | Node disconnected (kept in list temporarily) |

---

### `session_assigned`
Sent when the user reaches the front of the queue and gains control of a node.

```json
{
  "type": "session_assigned",
  "session_id": "sess-abc123",
  "node_id": "pi-node-01",
  "queue_position": 0
}
```

`queue_position: 0` means the user has control now.

---

### `queue_update`
Sent to users waiting in queue when their position changes.

```json
{
  "type": "queue_update",
  "session_id": "sess-abc123",
  "queue_position": 2
}
```

---

### `experiment_data`
Relayed from Pi to the browser session that owns the node. Identical payload structure as Pi → Server, with `node_id` added.

```json
{
  "type": "experiment_data",
  "node_id": "pi-node-01",
  "payload": {
    "timestamp": 1742512800.123,
    "angle_measured": 44.7,
    "angle_reference": 45.0,
    "control_voltage": 1.23
  }
}
```

---

### `experiment_event`
Relayed from Pi to the owning browser session.

```json
{
  "type": "experiment_event",
  "node_id": "pi-node-01",
  "event": "started|stopped|error",
  "message": ""
}
```

---

## Browser → Server Messages

### `request_session`
User requests exclusive access to a node. If node is idle, session is granted immediately. If busy, user is added to queue.

```json
{
  "type": "request_session",
  "node_id": "pi-node-01"
}
```

Server responds with `session_assigned` (if granted immediately) or `queue_update` (if queued).

---

### `cmd_start_experiment`
Start an experiment on the node the session owns.

```json
{
  "type": "cmd_start_experiment",
  "session_id": "sess-abc123",
  "experiment_name": "square_wave_tracking",
  "params": {
    "angle_deg": 45.0,
    "period_sec": 4.0,
    "kp": 10.0
  }
}
```

Server validates `session_id` ownership before forwarding to Pi.

---

### `cmd_stop_experiment`
Stop the currently running experiment.

```json
{
  "type": "cmd_stop_experiment",
  "session_id": "sess-abc123"
}
```

---

### `release_session`
User voluntarily releases their session. Node becomes idle, next user in queue is promoted.

```json
{
  "type": "release_session",
  "session_id": "sess-abc123"
}
```

**Note:** Session is also auto-released by the server when the browser WebSocket disconnects. The server then auto-sends `cmd_stop_experiment` to the Pi.

---

## Hardware Type Registry

| `hardware_type` string | Hardware |
|---|---|
| `qube_servo3` | Quanser QUBE-Servo 3 |
| `qcar` | Quanser QCar (future) |
| `qarm` | Quanser QArm (future) |
| `qaero` | Quanser QAero (future) |

New hardware types are registered here when added. No server or frontend code changes are required — the type string is purely informational for display purposes.
