# Phase 4 — React Frontend

## Context

Phases 1–3 (auth, Pi agent, server core) are complete. Phase 4 builds the React frontend.
The scaffold already exists at `frontend/` with React 19, TypeScript, Vite, Tailwind CSS 4,
Zustand 5, Recharts 3, and Axios. `src/App.tsx` is boilerplate and will be fully replaced.

---

## Architecture

**Routing**: no react-router needed — App.tsx holds `page: "login" | "register" | "lab"` state.
If `token` exists in localStorage (Zustand persist), mount LabPage directly.

**WebSocket**: per-node connection. Connecting to a node IS the session claim. One active WS
at a time. `labSocket.ts` is a module-level singleton (not React state) — exported functions
`connect`, `send`, `disconnect`.

**WS URL construction**: use `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/client/${nodeId}?token=${token}` — works in both dev (Vite proxy) and prod (same host).

**Video URL**: `/stream/${nodeId}?token=${token}` — the server's `get_current_user` dependency
accepts `?token=` so `<img>` tags (which can't set headers) work.

**Vite proxy**: add to `vite.config.ts` so dev frontend (`localhost:5173`) can reach the
server (`localhost:8000`) without CORS issues.

---

## Files to Create / Modify (in order)

### 1. `vite.config.ts` — add dev proxy

```typescript
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/api": { target: "http://localhost:8000", changeOrigin: true },
      "/ws": { target: "ws://localhost:8000", ws: true },
      "/stream": { target: "http://localhost:8000", changeOrigin: true },
    },
  },
});
```

---

### 2. `src/index.css` — minimal global reset (replace boilerplate)

```css
*,
*::before,
*::after {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}
body {
  font-family: system-ui, sans-serif;
  background: #0f172a;
  color: #e2e8f0;
}
```

---

### 3. `src/types/messages.ts`

```typescript
// REST
export interface NodeInfo {
  node_id: string;
  hardware_type: string;
  status: "idle" | "in_use";
  last_seen: number;
}

export interface ParamSchema {
  type: "float" | "int";
  min: number;
  max: number;
  default: number;
  label: string;
}

export interface ExperimentInfo {
  name: string;
  display_name: string;
  data_channels: string[];
  params_schema: Record<string, ParamSchema>;
}

// Server → Client WS messages
export type ServerMessage =
  | { type: "session_claimed"; node_id: string }
  | { type: "node_disconnected" }
  | { type: "experiment_data"; payload: Record<string, number> }
  | {
      type: "experiment_event";
      event: "started" | "stopped" | "error";
      message?: string;
    }
  | { type: "error"; message: string };

// Client → Server WS messages
export type ClientMessage =
  | {
      type: "cmd_start_experiment";
      experiment_name: string;
      params: Record<string, number>;
    }
  | { type: "cmd_stop_experiment" };
```

---

### 4. `src/store/authStore.ts`

```typescript
import { create } from "zustand";
import { persist } from "zustand/middleware";

interface AuthState {
  token: string | null;
  userName: string | null;
  login: (token: string, name: string) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      userName: null,
      login: (token, userName) => set({ token, userName }),
      logout: () => set({ token: null, userName: null }),
    }),
    { name: "q-remote-lab-auth" },
  ),
);
```

---

### 5. `src/api/authClient.ts`

```typescript
import axios from "axios";

const base = axios.create({ baseURL: "/api/auth" });

export async function login(email: string, password: string) {
  const res = await base.post<{ access_token: string }>("/login", {
    email,
    password,
  });
  return res.data;
}

export async function register(name: string, email: string, password: string) {
  const res = await base.post<{ id: number; name: string; email: string }>(
    "/register",
    { name, email, password },
  );
  return res.data;
}
```

---

### 6. `src/api/restClient.ts`

```typescript
import axios from "axios";
import { useAuthStore } from "../store/authStore";
import type { ExperimentInfo, NodeInfo } from "../types/messages";

const client = axios.create({ baseURL: "/api" });

client.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export async function fetchNodes(): Promise<NodeInfo[]> {
  const res = await client.get<NodeInfo[]>("/nodes");
  return res.data;
}

export async function fetchExperiments(
  nodeId: string,
): Promise<ExperimentInfo[]> {
  const res = await client.get<ExperimentInfo[]>(
    `/nodes/${nodeId}/experiments`,
  );
  return res.data;
}
```

---

### 7. `src/store/labStore.ts`

`dataBuffer` is a 500-point ring buffer of data point objects. Each object has numeric keys
(all channels + `timestamp`). The buffer is replaced with a new array capped at 500.

```typescript
import { create } from "zustand";
import type { ExperimentInfo, NodeInfo } from "../types/messages";

export type DataPoint = Record<string, number>;
export type SessionStatus = "disconnected" | "connecting" | "claimed" | "error";
export type ExperimentStatus = "idle" | "running";

const MAX_BUFFER = 500;

interface LabState {
  nodes: NodeInfo[];
  selectedNodeId: string | null;
  experiments: ExperimentInfo[];
  selectedExperiment: ExperimentInfo | null;
  sessionStatus: SessionStatus;
  sessionError: string | null;
  experimentStatus: ExperimentStatus;
  dataBuffer: DataPoint[];

  setNodes: (nodes: NodeInfo[]) => void;
  setSelectedNodeId: (id: string | null) => void;
  setExperiments: (exps: ExperimentInfo[]) => void;
  setSelectedExperiment: (exp: ExperimentInfo | null) => void;
  setSessionStatus: (s: SessionStatus) => void;
  setSessionError: (err: string | null) => void;
  setExperimentStatus: (s: ExperimentStatus) => void;
  appendData: (point: DataPoint) => void;
  clearData: () => void;
}

export const useLabStore = create<LabState>((set) => ({
  nodes: [],
  selectedNodeId: null,
  experiments: [],
  selectedExperiment: null,
  sessionStatus: "disconnected",
  sessionError: null,
  experimentStatus: "idle",
  dataBuffer: [],

  setNodes: (nodes) => set({ nodes }),
  setSelectedNodeId: (id) => set({ selectedNodeId: id }),
  setExperiments: (experiments) => set({ experiments }),
  setSelectedExperiment: (exp) =>
    set({ selectedExperiment: exp, dataBuffer: [] }),
  setSessionStatus: (sessionStatus) => set({ sessionStatus }),
  setSessionError: (sessionError) => set({ sessionError }),
  setExperimentStatus: (experimentStatus) => set({ experimentStatus }),
  appendData: (point) =>
    set((s) => ({
      dataBuffer:
        s.dataBuffer.length >= MAX_BUFFER
          ? [...s.dataBuffer.slice(1), point]
          : [...s.dataBuffer, point],
    })),
  clearData: () => set({ dataBuffer: [] }),
}));
```

---

### 8. `src/api/labSocket.ts`

Module-level WebSocket singleton. Dispatches to labStore directly (no React state).

```typescript
import type { ClientMessage, ServerMessage } from "../types/messages";
import { useLabStore } from "../store/labStore";

let ws: WebSocket | null = null;

export function connect(nodeId: string, token: string): void {
  disconnect();
  const proto = location.protocol === "https:" ? "wss" : "ws";
  useLabStore.getState().setSessionStatus("connecting");
  useLabStore.getState().setSessionError(null);

  ws = new WebSocket(
    `${proto}://${location.host}/ws/client/${nodeId}?token=${token}`,
  );

  ws.onmessage = (event: MessageEvent) => {
    const msg = JSON.parse(event.data) as ServerMessage;
    const store = useLabStore.getState();
    switch (msg.type) {
      case "session_claimed":
        store.setSessionStatus("claimed");
        break;
      case "experiment_data":
        store.appendData(msg.payload);
        break;
      case "experiment_event":
        if (msg.event === "started") store.setExperimentStatus("running");
        if (msg.event === "stopped") store.setExperimentStatus("idle");
        if (msg.event === "error") store.setExperimentStatus("idle");
        break;
      case "node_disconnected":
        store.setSessionStatus("disconnected");
        store.setExperimentStatus("idle");
        break;
      case "error":
        store.setSessionStatus("error");
        store.setSessionError(msg.message);
        break;
    }
  };

  ws.onclose = () => {
    const store = useLabStore.getState();
    if (store.sessionStatus !== "error") {
      store.setSessionStatus("disconnected");
    }
    store.setExperimentStatus("idle");
  };
}

export function send(msg: ClientMessage): void {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

export function disconnect(): void {
  ws?.close();
  ws = null;
}
```

---

### 9. `src/components/auth/LoginPage.tsx`

```tsx
import { useState } from "react";
import { login } from "../../api/authClient";
import { useAuthStore } from "../../store/authStore";

interface Props {
  onGoRegister: () => void;
}

export function LoginPage({ onGoRegister }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const authLogin = useAuthStore((s) => s.login);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { access_token } = await login(email, password);
      // Decode name from JWT payload (base64 — just show email prefix as fallback)
      const name = email.split("@")[0];
      authLogin(access_token, name);
    } catch {
      setError("Invalid email or password");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-900">
      <div className="w-full max-w-sm bg-slate-800 rounded-xl p-8 shadow-xl">
        <h1 className="text-2xl font-bold text-white mb-6">Q Remote Lab</h1>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm text-slate-400 mb-1">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full bg-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-sm text-slate-400 mb-1">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full bg-slate-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          {error && <p className="text-red-400 text-sm">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 rounded-lg py-2 font-medium text-white transition"
          >
            {loading ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <p className="mt-4 text-sm text-slate-400 text-center">
          No account?{" "}
          <button
            onClick={onGoRegister}
            className="text-indigo-400 hover:underline"
          >
            Register
          </button>
        </p>
      </div>
    </div>
  );
}
```

---

### 10. `src/components/auth/RegisterPage.tsx`

Same structure as LoginPage. Calls `register()` then auto-logs in.

```tsx
import { useState } from "react";
import { register } from "../../api/authClient";
import { login } from "../../api/authClient";
import { useAuthStore } from "../../store/authStore";

interface Props {
  onGoLogin: () => void;
}

export function RegisterPage({ onGoLogin }: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const authLogin = useAuthStore((s) => s.login);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await register(name, email, password);
      const { access_token } = await login(email, password);
      authLogin(access_token, name);
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { detail?: string } } })
        ?.response?.data?.detail;
      setError(msg ?? "Registration failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-900">
      <div className="w-full max-w-sm bg-slate-800 rounded-xl p-8 shadow-xl">
        <h1 className="text-2xl font-bold text-white mb-6">Create Account</h1>
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* name, email, password inputs — same pattern as LoginPage */}
          ...
          <button
            type="submit"
            disabled={loading}
            className="w-full bg-indigo-600 ..."
          >
            {loading ? "Creating account…" : "Create account"}
          </button>
        </form>
        <p className="mt-4 text-sm text-slate-400 text-center">
          Have an account?{" "}
          <button
            onClick={onGoLogin}
            className="text-indigo-400 hover:underline"
          >
            Sign in
          </button>
        </p>
      </div>
    </div>
  );
}
```

---

### 11. `src/components/lab/NodeSelector.tsx`

Fetches `GET /api/nodes` on mount and on a 5s poll. Renders a card grid.
Clicking an idle node connects the WS and sets `selectedNodeId`.

```tsx
import { useEffect } from "react";
import { fetchNodes } from "../../api/restClient";
import * as labSocket from "../../api/labSocket";
import { useLabStore } from "../../store/labStore";
import { useAuthStore } from "../../store/authStore";
import type { NodeInfo } from "../../types/messages";

export function NodeSelector() {
  const nodes = useLabStore((s) => s.nodes);
  const selectedNodeId = useLabStore((s) => s.selectedNodeId);
  const sessionStatus = useLabStore((s) => s.sessionStatus);
  const setNodes = useLabStore((s) => s.setNodes);
  const setSelectedNodeId = useLabStore((s) => s.setSelectedNodeId);
  const setExperiments = useLabStore((s) => s.setExperiments);
  const token = useAuthStore((s) => s.token)!;

  useEffect(() => {
    fetchNodes()
      .then(setNodes)
      .catch(() => {});
    const interval = setInterval(() => {
      fetchNodes()
        .then(setNodes)
        .catch(() => {});
    }, 5000);
    return () => clearInterval(interval);
  }, []);

  function handleSelect(node: NodeInfo) {
    if (node.node_id === selectedNodeId) return;
    setSelectedNodeId(node.node_id);
    setExperiments([]);
    labSocket.connect(node.node_id, token);
  }

  return (
    <div>
      <h2 className="text-lg font-semibold text-slate-300 mb-3">Lab Nodes</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {nodes.length === 0 && (
          <p className="text-slate-500 text-sm col-span-2">
            No nodes connected.
          </p>
        )}
        {nodes.map((node) => (
          <button
            key={node.node_id}
            onClick={() => handleSelect(node)}
            className={`text-left p-4 rounded-xl border transition
              ${
                selectedNodeId === node.node_id && sessionStatus === "claimed"
                  ? "border-indigo-500 bg-indigo-950"
                  : "border-slate-700 bg-slate-800 hover:border-slate-500"
              }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-medium text-white">{node.node_id}</span>
              <span
                className={`text-xs px-2 py-0.5 rounded-full font-medium
                ${node.status === "idle" ? "bg-green-900 text-green-300" : "bg-yellow-900 text-yellow-300"}`}
              >
                {node.status}
              </span>
            </div>
            <span className="text-sm text-slate-400">{node.hardware_type}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
```

---

### 12. `src/components/lab/ExperimentSelector.tsx`

Shown only when `sessionStatus === 'claimed'`. Fetches experiments from REST when
`selectedNodeId` changes. Clicking selects it in the store.

---

### 13. `src/components/lab/ExperimentControls.tsx`

Renders a form from `selectedExperiment.params_schema`. Each key = one number input.
Maintains local `params` state initialised from `default` values. On submit: calls
`labSocket.send({ type: 'cmd_start_experiment', experiment_name, params })`.

```tsx
// Local state:
const [params, setParams] = useState<Record<string, number>>(() =>
  Object.fromEntries(
    Object.entries(experiment.params_schema).map(([k, v]) => [k, v.default]),
  ),
);
// Renders one <input type="number" min max> per entry in params_schema
// "Start" disabled if experimentStatus === 'running'
// "Stop" visible only when running
```

---

### 14. `src/components/lab/DataPlot.tsx`

Generic Recharts chart — no QUBE-specific code. Reads `dataBuffer` from store.
Rolling 30s window: filter `dataBuffer` where `point.timestamp >= latestTs - 30`.

```tsx
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

const COLORS = ["#6366f1", "#22d3ee", "#f59e0b", "#34d399", "#f43f5e"];

export function DataPlot({ channels }: { channels: string[] }) {
  const dataBuffer = useLabStore((s) => s.dataBuffer);
  const latest = dataBuffer.at(-1)?.timestamp ?? 0;
  const window = dataBuffer.filter((p) => p.timestamp >= latest - 30);

  return (
    <ResponsiveContainer width="100%" height={280}>
      <LineChart data={window}>
        <XAxis
          dataKey="timestamp"
          type="number"
          domain={["auto", "auto"]}
          tickFormatter={(v) => `${v.toFixed(1)}s`}
        />
        <YAxis />
        <Tooltip />
        <Legend />
        {channels.map((ch, i) => (
          <Line
            key={ch}
            type="monotone"
            dataKey={ch}
            dot={false}
            stroke={COLORS[i % COLORS.length]}
            strokeWidth={1.5}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
```

`isAnimationActive={false}` is critical — prevents chart from re-animating on every 25Hz update.

---

### 15. `src/components/lab/VideoFeed.tsx`

```tsx
import { useState } from "react";
import { useAuthStore } from "../../store/authStore";

export function VideoFeed({ nodeId }: { nodeId: string }) {
  const token = useAuthStore((s) => s.token);
  const [offline, setOffline] = useState(false);
  const src = `/stream/${nodeId}?token=${token}`;

  return offline ? (
    <div className="w-full aspect-video bg-slate-800 rounded-xl flex items-center justify-center text-slate-500">
      Video unavailable
    </div>
  ) : (
    <img
      src={src}
      onError={() => setOffline(true)}
      className="w-full rounded-xl object-cover"
      alt="Live feed"
    />
  );
}
```

---

### 16. `src/components/lab/SessionStatus.tsx`

```tsx
import * as labSocket from "../../api/labSocket";
import { useLabStore } from "../../store/labStore";

export function SessionStatus() {
  const status = useLabStore((s) => s.sessionStatus);
  const error = useLabStore((s) => s.sessionError);
  const setSelectedNodeId = useLabStore((s) => s.setSelectedNodeId);
  const setSessionStatus = useLabStore((s) => s.setSessionStatus);

  function handleRelease() {
    labSocket.disconnect();
    setSelectedNodeId(null);
    setSessionStatus("disconnected");
  }

  if (status === "disconnected") return null;

  return (
    <div className="bg-slate-800 rounded-xl p-4 text-sm">
      {status === "connecting" && (
        <p className="text-slate-400">Connecting to node…</p>
      )}
      {status === "claimed" && (
        <div className="flex items-center justify-between">
          <span className="text-green-400 font-medium">You have control</span>
          <button
            onClick={handleRelease}
            className="text-xs bg-slate-700 hover:bg-slate-600 px-3 py-1 rounded-lg transition"
          >
            Release
          </button>
        </div>
      )}
      {status === "error" && (
        <p className="text-red-400">{error ?? "Connection error"}</p>
      )}
    </div>
  );
}
```

---

### 17. `src/components/lab/LabPage.tsx`

Two-column layout. Left: video + session status. Right: node selector + experiment panel.
The experiment panel (selector, controls, plot) is only visible when `sessionStatus === 'claimed'`.

```tsx
// Pseudo-structure:
<div class="min-h-screen bg-slate-900">
  <header> {/* title + username + logout */} </header>
  <main class="grid grid-cols-[320px_1fr] gap-6 p-6 max-w-7xl mx-auto">
    <aside>
      {selectedNodeId && sessionStatus === "claimed" && (
        <VideoFeed nodeId={selectedNodeId} />
      )}
      <SessionStatus />
    </aside>
    <section>
      <NodeSelector />
      {sessionStatus === "claimed" && selectedExperiment && (
        <>
          <ExperimentSelector />
          <ExperimentControls />
          <DataPlot channels={selectedExperiment.data_channels} />
        </>
      )}
      {sessionStatus === "claimed" && !selectedExperiment && (
        <ExperimentSelector />
      )}
    </section>
  </main>
</div>
```

---

### 18. `src/App.tsx` — replace boilerplate

```tsx
import { useAuthStore } from "./store/authStore";
import { useState } from "react";
import { LoginPage } from "./components/auth/LoginPage";
import { RegisterPage } from "./components/auth/RegisterPage";
import { LabPage } from "./components/lab/LabPage";

type Page = "login" | "register";

export default function App() {
  const token = useAuthStore((s) => s.token);
  const [page, setPage] = useState<Page>("login");

  if (token) return <LabPage />;
  if (page === "register")
    return <RegisterPage onGoLogin={() => setPage("login")} />;
  return <LoginPage onGoRegister={() => setPage("register")} />;
}
```

---

## Critical Files to Modify/Create

| File                                                 | Action                      |
| ---------------------------------------------------- | --------------------------- |
| `frontend/vite.config.ts`                            | Add proxy (api, ws, stream) |
| `frontend/src/index.css`                             | Replace with minimal reset  |
| `frontend/src/App.css`                               | Delete (not needed)         |
| `frontend/src/App.tsx`                               | Full replacement            |
| `frontend/src/types/messages.ts`                     | Create                      |
| `frontend/src/store/authStore.ts`                    | Create                      |
| `frontend/src/store/labStore.ts`                     | Create                      |
| `frontend/src/api/authClient.ts`                     | Create                      |
| `frontend/src/api/restClient.ts`                     | Create                      |
| `frontend/src/api/labSocket.ts`                      | Create                      |
| `frontend/src/components/auth/LoginPage.tsx`         | Create                      |
| `frontend/src/components/auth/RegisterPage.tsx`      | Create                      |
| `frontend/src/components/lab/NodeSelector.tsx`       | Create                      |
| `frontend/src/components/lab/ExperimentSelector.tsx` | Create                      |
| `frontend/src/components/lab/ExperimentControls.tsx` | Create                      |
| `frontend/src/components/lab/DataPlot.tsx`           | Create                      |
| `frontend/src/components/lab/VideoFeed.tsx`          | Create                      |
| `frontend/src/components/lab/SessionStatus.tsx`      | Create                      |
| `frontend/src/components/lab/LabPage.tsx`            | Create                      |

No backend changes required. `frontend/src/assets/` and `public/` can stay as-is.

---

## Verification

1. `cd frontend && npm run dev` — dev server starts on :5173
2. Navigate to `http://localhost:5173` — login page renders
3. Register new account → auto-logged in → lab page renders
4. `GET /api/nodes` runs (verify in network tab) — "No nodes connected" shown
5. Start Pi mock or real Pi → node card appears after next poll
6. Click node → WS opens, `session_claimed` received, status turns green
7. Experiment selector appears, select experiment → controls form renders from schema
8. Click Start → chart begins updating at ~25Hz
9. Click Stop → chart freezes, experiment status = idle
10. Click Release → session released, node back to idle
