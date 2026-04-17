import { useEffect } from 'react';
import * as labSocket from '../../api/labSocket';
import { fetchNodes } from '../../api/restClient';
import { useAuthStore } from '../../store/authStore';
import { useLabStore } from '../../store/labStore';
import type { NodeInfo } from '../../types/messages';

export function NodeSelector() {
  const nodes = useLabStore((s) => s.nodes);
  const selectedNodeId = useLabStore((s) => s.selectedNodeId);
  const sessionStatus = useLabStore((s) => s.sessionStatus);
  const setNodes = useLabStore((s) => s.setNodes);
  const setSelectedNodeId = useLabStore((s) => s.setSelectedNodeId);
  const setExperiments = useLabStore((s) => s.setExperiments);
  const setSelectedExperiment = useLabStore((s) => s.setSelectedExperiment);
  const token = useAuthStore((s) => s.token)!;

  useEffect(() => {
    fetchNodes().then(setNodes).catch(() => {});
    const interval = setInterval(() => {
      fetchNodes().then(setNodes).catch(() => {});
    }, 5000);
    return () => clearInterval(interval);
  }, [setNodes]);

  function handleSelect(node: NodeInfo) {
    if (node.node_id === selectedNodeId && sessionStatus === 'claimed') return;
    setSelectedNodeId(node.node_id);
    setExperiments([]);
    setSelectedExperiment(null);
    labSocket.connect(node.node_id, token);
  }

  return (
    <div>
      <h2 className="text-lg font-semibold text-slate-300 mb-3">Lab Nodes</h2>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {nodes.length === 0 && (
          <p className="text-slate-500 text-sm col-span-2">No nodes connected to the server.</p>
        )}
        {nodes.map((node) => {
          const isSelected = node.node_id === selectedNodeId && sessionStatus === 'claimed';
          return (
            <button
              key={node.node_id}
              onClick={() => handleSelect(node)}
              className={`text-left p-4 rounded-xl border transition-colors ${
                isSelected
                  ? 'border-indigo-500 bg-indigo-950'
                  : 'border-slate-700 bg-slate-800 hover:border-slate-500'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-medium text-white text-sm">{node.node_id}</span>
                <span
                  className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                    node.status === 'idle'
                      ? 'bg-green-900 text-green-300'
                      : 'bg-yellow-900 text-yellow-300'
                  }`}
                >
                  {node.status}
                </span>
              </div>
              <span className="text-xs text-slate-400">{node.hardware_type}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
