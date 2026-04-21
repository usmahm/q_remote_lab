import { useEffect } from 'react';
import { fetchExperiments } from '../../api/restClient';
import { useLabStore } from '../../store/labStore';
import { Skeleton } from '../ui/Skeleton';

function ChevronRight() {
  return (
    <svg
      className="w-3.5 h-3.5 text-slate-500 shrink-0"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2.5}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
    </svg>
  );
}

export function ExperimentSelector() {
  const selectedNodeId = useLabStore((s) => s.selectedNodeId);
  const experiments = useLabStore((s) => s.experiments);
  const selectedExperiment = useLabStore((s) => s.selectedExperiment);
  const setExperiments = useLabStore((s) => s.setExperiments);
  const setSelectedExperiment = useLabStore((s) => s.setSelectedExperiment);

  const loading = selectedNodeId !== null && experiments.length === 0;

  useEffect(() => {
    if (!selectedNodeId) return;
    fetchExperiments(selectedNodeId).then(setExperiments).catch(() => {});
  }, [selectedNodeId, setExperiments]);

  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider px-0.5 mb-3">
        Experiments
      </h3>

      {loading && (
        <div className="space-y-2">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      )}

      {!loading && experiments.length === 0 && (
        <p className="text-slate-500 text-sm py-4 text-center">No experiments available</p>
      )}

      {experiments.map((exp) => {
        const isSelected = selectedExperiment?.name === exp.name;
        return (
          <button
            key={exp.name}
            onClick={() => setSelectedExperiment(exp)}
            className={`w-full text-left px-4 py-3 rounded-xl border flex items-center justify-between
              transition-all duration-150
              ${
                isSelected
                  ? 'border-indigo-500/60 bg-indigo-500/8 shadow-[inset_3px_0_0_#6366f1]'
                  : 'border-slate-700/60 bg-slate-800/40 hover:border-slate-600 hover:bg-slate-800/80'
              }`}
          >
            <div className="min-w-0">
              <p
                className={`text-sm font-medium truncate ${isSelected ? 'text-indigo-300' : 'text-slate-200'}`}
              >
                {exp.display_name}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {exp.data_channels.length} channel{exp.data_channels.length !== 1 ? 's' : ''}
              </p>
            </div>
            <ChevronRight />
          </button>
        );
      })}
    </div>
  );
}
