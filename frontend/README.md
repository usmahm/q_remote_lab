# Q Remote Lab — Frontend

The React web application that lets users discover connected lab nodes, claim exclusive sessions, configure and run experiments, watch a live camera feed, and monitor real-time sensor data — all from the browser.

---

## Tech stack

| Library      | Version | Purpose                         |
| ------------ | ------- | ------------------------------- |
| React        | 19      | UI framework                    |
| TypeScript   | 5.9     | Type safety                     |
| Vite         | 8       | Dev server + production bundler |
| Tailwind CSS | 4       | Utility-first styling           |
| Zustand      | 5       | Client state management         |
| Recharts     | 3       | Real-time data chart            |
| Axios        | 1       | HTTP REST client                |

---

## Project structure

```
frontend/
├── .env                        # Local environment variables (gitignored)
├── .env.example                # Template — copy to .env and fill in
├── vite.config.ts
├── tsconfig.app.json
└── src/
    ├── main.tsx                # React root mount
    ├── App.tsx                 # Auth gate + page state machine
    ├── index.css               # Tailwind import + global reset + keyframes
    │
    ├── types/
    │   └── messages.ts         # All TypeScript types (NodeInfo, ExperimentInfo, WS messages)
    │
    ├── store/
    │   ├── authStore.ts        # JWT token + userName, persisted to localStorage
    │   └── labStore.ts         # Node list, session status, experiment status, data buffer
    │
    ├── api/
    │   ├── authClient.ts       # POST /api/auth/login, /register
    │   ├── restClient.ts       # GET /api/nodes, /api/nodes/{id}/experiments
    │   └── labSocket.ts        # WebSocket singleton — connect / send / disconnect
    │
    └── components/
        ├── auth/
        │   ├── LoginPage.tsx
        │   └── RegisterPage.tsx
        ├── lab/
        │   ├── LabPage.tsx
        │   ├── Sidebar.tsx
        │   ├── MainWorkspace.tsx
        │   ├── ExperimentSelector.tsx
        │   ├── ExperimentControls.tsx
        │   ├── DataPlot.tsx
        │   └── VideoFeed.tsx
        └── ui/
            ├── Skeleton.tsx
            └── StatusDot.tsx
```

---

## Setup

```bash
cd frontend
npm install
```

### Configure environment

```bash
cp .env.example .env
```

Edit `.env`:

| Variable       | Example                     | Description                                                                           |
| -------------- | --------------------------- | ------------------------------------------------------------------------------------- |
| `VITE_API_URL` | `http://192.168.0.186:8000` | Base URL for all REST requests and the video stream. Set to the lab server's address. |
| `VITE_WS_URL`  | `ws://192.168.0.186:8000`   | Base URL for the WebSocket connection. Same host as above, `ws://` scheme.            |

Both variables point at the same server — only the scheme differs (`http` vs `ws`).

---

## Running

| Command           | Description                                      |
| ----------------- | ------------------------------------------------ |
| `npm run dev`     | Start Vite dev server on `http://localhost:5173` |
| `npm run build`   | TypeScript check + production build → `dist/`    |
| `npm run preview` | Serve the production build locally               |
| `npm run lint`    | Run ESLint                                       |

---

## Architecture

### Client-side routing

There is no router library. `App.tsx` holds a `page: 'login' | 'register'` state variable. If a JWT token exists in localStorage (written by `authStore`), `<LabPage>` is rendered immediately — returning users skip the login screen. Navigating between login and register swaps the state variable.

### State management

Two Zustand stores:

**`authStore`** — persisted to `localStorage` under the key `q-remote-lab-auth`. Survives page refresh. Holds `token` and `userName`. Calling `logout()` clears both.

**`labStore`** — ephemeral (never persisted). Holds:

- `nodes` — list of connected nodes, polled every 5 s by `Sidebar`
- `selectedNodeId`, `sessionStatus` (`disconnected | connecting | claimed | error`), `sessionError`
- `experiments`, `selectedExperiment`
- `experimentStatus` (`idle | running`)
- `dataBuffer` — a 500-point ring buffer of `Record<string, number>` data points. When the buffer is full the oldest point is dropped.

### WebSocket

`src/api/labSocket.ts` holds a module-level `ws: WebSocket | null` variable — it is **not** React state. This means the connection outlives component re-renders and is never accidentally recreated.

```
connect(nodeId, token)
  → new WebSocket(`${VITE_WS_URL}/ws/client/${nodeId}?token=${token}`)
  → onmessage dispatches directly to useLabStore.getState()

send(msg)    → ws.send(JSON.stringify(msg))
disconnect() → ws.close(); ws = null
```

The token is passed as a query parameter rather than a header because the browser WebSocket API does not support custom headers.

### API clients

`authClient.ts` and `restClient.ts` use Axios with `baseURL` set from `VITE_API_URL`. `restClient` attaches the JWT automatically via a request interceptor that reads `useAuthStore.getState().token`.

`VideoFeed` uses a plain `<img>` tag pointed at `VITE_API_URL/stream/{nodeId}?token=...`. The server returns an MJPEG multipart stream; the token is in the query parameter for the same reason as the WebSocket — `<img>` tags cannot set `Authorization` headers.

---

<!-- <details>
<summary><strong>Component reference</strong></summary>

| Component | File | Description |
|---|---|---|
| `App` | `src/App.tsx` | Root component. Auth gate + `login / register` page state machine. |
| `LoginPage` | `src/components/auth/LoginPage.tsx` | Email/password form. On success calls `authStore.login()` with the JWT. |
| `RegisterPage` | `src/components/auth/RegisterPage.tsx` | Name/email/password form. Registers then auto-logs in. |
| `LabPage` | `src/components/lab/LabPage.tsx` | Top-level lab shell. Renders `<Sidebar>` + `<MainWorkspace>` side by side. |
| `Sidebar` | `src/components/lab/Sidebar.tsx` | Fixed 240px sidebar. Node list (polled every 5 s), session status strip, user avatar + sign out. Owns `labSocket.connect / disconnect` calls. |
| `MainWorkspace` | `src/components/lab/MainWorkspace.tsx` | Context-driven main area. Renders `EmptyState` / `ConnectingState` (skeletons) / full workspace depending on `sessionStatus`. |
| `ExperimentSelector` | `src/components/lab/ExperimentSelector.tsx` | Fetches and lists experiments for the selected node. Skeleton shown while loading. Left-bar accent on selected item. |
| `ExperimentControls` | `src/components/lab/ExperimentControls.tsx` | Renders a slider per entry in `params_schema`. Live value display. "Run Experiment" / "Stop Experiment" CTA. Sliders disabled while running. |
| `DataPlot` | `src/components/lab/DataPlot.tsx` | Recharts `LineChart` with a 30-second rolling window. `isAnimationActive={false}` on all lines — required for 25 Hz update performance. Shows a "LIVE" badge when `experimentStatus === 'running'`. |
| `VideoFeed` | `src/components/lab/VideoFeed.tsx` | MJPEG stream displayed via `<img>`. Skeleton overlay until first frame loads. Offline fallback message if the stream errors. |
| `Skeleton` | `src/components/ui/Skeleton.tsx` | Animated `animate-pulse` shimmer placeholder. Accepts `className` for sizing. |
| `StatusDot` | `src/components/ui/StatusDot.tsx` | 8px dot. Pulsing green for `idle`, solid amber for `in_use`. |

</details> -->
