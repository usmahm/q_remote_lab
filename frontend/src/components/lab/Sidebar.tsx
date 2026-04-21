import { useEffect, useState } from "react";
import * as labSocket from "../../api/labSocket";
import { fetchNodes } from "../../api/restClient";
import { useAuthStore } from "../../store/authStore";
import { useLabStore } from "../../store/labStore";
import { Skeleton } from "../ui/Skeleton";
import { StatusDot } from "../ui/StatusDot";
import type { NodeInfo } from "../../types/messages";

function Spinner() {
  return (
    <svg
      className="w-3.5 h-3.5 animate-spin text-indigo-400 shrink-0"
      fill="none"
      viewBox="0 0 24 24"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8v8z"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      className="w-3.5 h-3.5 text-green-400 shrink-0"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2.5}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}

export function Sidebar() {
  const nodes = useLabStore((s) => s.nodes);
  const selectedNodeId = useLabStore((s) => s.selectedNodeId);
  const sessionStatus = useLabStore((s) => s.sessionStatus);
  const sessionError = useLabStore((s) => s.sessionError);
  const experimentStatus = useLabStore((s) => s.experimentStatus);
  const setNodes = useLabStore((s) => s.setNodes);
  const setSelectedNodeId = useLabStore((s) => s.setSelectedNodeId);
  const setExperiments = useLabStore((s) => s.setExperiments);
  const setSelectedExperiment = useLabStore((s) => s.setSelectedExperiment);
  const setSessionStatus = useLabStore((s) => s.setSessionStatus);
  const [loadingNodes, setLoadingNodes] = useState(false);

  const userName = useAuthStore((s) => s.userName);
  const logout = useAuthStore((s) => s.logout);
  const token = useAuthStore((s) => s.token)!;

  useEffect(() => {
    const init = async () => {
      setLoadingNodes(true);
      try {
        const data = await fetchNodes();
        setNodes(data);
      } catch {
        // Handle error if needed
      } finally {
        setLoadingNodes(false);
      }
    };

    init();

    const id = setInterval(async () => {
      try {
        const data = await fetchNodes();
        setNodes(data);
      } catch {
        // Handle error if needed
      }
    }, 5000);
    return () => clearInterval(id);
  }, [setNodes]);

  function handleSelectNode(node: NodeInfo) {
    if (node.node_id === selectedNodeId && sessionStatus === "claimed") return;
    setSelectedNodeId(node.node_id);
    setExperiments([]);
    setSelectedExperiment(null);
    labSocket.connect(node.node_id, token);
  }

  function handleRelease() {
    labSocket.disconnect();
    setSelectedNodeId(null);
    setSelectedExperiment(null);
    setSessionStatus("disconnected");
  }

  function handleLogout() {
    labSocket.disconnect();
    logout();
  }

  return (
    <aside className="w-60 shrink-0 flex flex-col h-screen sticky top-0 bg-slate-900 border-r border-slate-800">
      {/* Brand */}
      <div className="px-5 py-5 border-b border-slate-800">
        <span className="text-sm font-bold text-white tracking-tight">
          Q Remote Lab
        </span>
      </div>

      {/* Node list */}
      <div className="flex-1 overflow-y-auto px-3 py-4">
        <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-widest px-2 mb-2">
          Nodes
        </p>

        {loadingNodes && (
          <div className="space-y-1.5">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full rounded-lg" />
            ))}
          </div>
        )}

        {nodes.length === 0 && !loadingNodes && (
          <p className="text-sm text-slate-500 italic">
            No nodes available, available nodes will appear here (refreshes
            every 5 seconds)
          </p>
        )}

        <div className="space-y-0.5">
          {nodes.map((node) => {
            const isSelected = node.node_id === selectedNodeId;
            const isConnecting = isSelected && sessionStatus === "connecting";
            const isClaimed = isSelected && sessionStatus === "claimed";

            return (
              <button
                key={node.node_id}
                onClick={() => handleSelectNode(node)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left
                  transition-all duration-150
                  ${
                    isSelected
                      ? "bg-indigo-500/10 border-l-2 border-indigo-500 pl-[10px]"
                      : "hover:bg-slate-800 border-l-2 border-transparent"
                  }`}
              >
                <StatusDot status={node.status} />
                <div className="flex-1 min-w-0">
                  <p
                    className={`text-sm font-medium truncate ${isSelected ? "text-indigo-300" : "text-slate-200"}`}
                  >
                    {node.node_id}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {node.hardware_type}
                  </p>
                </div>
                {isConnecting && <Spinner />}
                {isClaimed && <CheckIcon />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Session strip */}
      {sessionStatus !== "disconnected" && (
        <div className="px-4 py-3 border-t border-slate-800">
          {sessionStatus === "connecting" && (
            <p className="text-xs text-slate-400 flex items-center gap-2">
              <Spinner /> Connecting…
            </p>
          )}
          {sessionStatus === "claimed" && (
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span
                  className="w-1.5 h-1.5 rounded-full bg-green-400"
                  style={{ animation: "pulse-dot 1.4s ease-in-out infinite" }}
                />
                <span className="text-xs text-green-400 font-medium">
                  {experimentStatus === "running" ? "Running" : "Connected"}
                </span>
              </div>
              <button
                onClick={handleRelease}
                className="text-[11px] text-slate-400 hover:text-slate-200 transition-colors"
              >
                Release
              </button>
            </div>
          )}
          {sessionStatus === "error" && (
            <p className="text-xs text-red-400 truncate">
              {sessionError ?? "Connection error"}
            </p>
          )}
        </div>
      )}

      {/* User footer */}
      <div className="px-4 py-4 border-t border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-full bg-indigo-600 flex items-center justify-center text-[11px] font-bold text-white shrink-0">
            {(userName ?? "?")[0].toUpperCase()}
          </div>
          <span className="text-xs text-slate-400 truncate">{userName}</span>
        </div>
        <button
          onClick={handleLogout}
          className="text-[11px] text-slate-500 hover:text-slate-300 transition-colors"
        >
          Sign out
        </button>
      </div>
    </aside>
  );
}
