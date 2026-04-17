import { disconnect } from '../../api/labSocket';
import { useLabStore } from '../../store/labStore';

export function SessionStatus() {
  const status = useLabStore((s) => s.sessionStatus);
  const error = useLabStore((s) => s.sessionError);
  const experimentStatus = useLabStore((s) => s.experimentStatus);
  const setSelectedNodeId = useLabStore((s) => s.setSelectedNodeId);
  const setSessionStatus = useLabStore((s) => s.setSessionStatus);
  const setSelectedExperiment = useLabStore((s) => s.setSelectedExperiment);

  function handleRelease() {
    disconnect();
    setSelectedNodeId(null);
    setSelectedExperiment(null);
    setSessionStatus('disconnected');
  }

  if (status === 'disconnected') return null;

  return (
    <div className="bg-slate-800 rounded-xl p-4 text-sm">
      {status === 'connecting' && (
        <p className="text-slate-400">Connecting to node…</p>
      )}
      {status === 'claimed' && (
        <div className="flex items-center justify-between">
          <div>
            <span className="text-green-400 font-medium">You have control</span>
            {experimentStatus === 'running' && (
              <span className="ml-2 text-xs text-yellow-400">● Experiment running</span>
            )}
          </div>
          <button
            onClick={handleRelease}
            className="text-xs bg-slate-700 hover:bg-slate-600 px-3 py-1 rounded-lg transition-colors"
          >
            Release
          </button>
        </div>
      )}
      {status === 'error' && (
        <p className="text-red-400">{error ?? 'Connection error'}</p>
      )}
    </div>
  );
}
