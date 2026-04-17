import { useEffect } from 'react';
import { fetchExperiments } from '../../api/restClient';
import { useLabStore } from '../../store/labStore';
import type { ExperimentInfo } from '../../types/messages';

export function ExperimentSelector() {
  const selectedNodeId = useLabStore((s) => s.selectedNodeId);
  const experiments = useLabStore((s) => s.experiments);
  const selectedExperiment = useLabStore((s) => s.selectedExperiment);
  const setExperiments = useLabStore((s) => s.setExperiments);
  const setSelectedExperiment = useLabStore((s) => s.setSelectedExperiment);

  useEffect(() => {
    if (!selectedNodeId) return;
    fetchExperiments(selectedNodeId).then(setExperiments).catch(() => {});
  }, [selectedNodeId, setExperiments]);

  function handleSelect(exp: ExperimentInfo) {
    setSelectedExperiment(exp);
  }

  return (
    <div>
      <h2 className="text-lg font-semibold text-slate-300 mb-3">Experiments</h2>
      {experiments.length === 0 ? (
        <p className="text-slate-500 text-sm">Loading experiments…</p>
      ) : (
        <div className="space-y-2">
          {experiments.map((exp) => (
            <button
              key={exp.name}
              onClick={() => handleSelect(exp)}
              className={`w-full text-left p-3 rounded-xl border transition-colors ${
                selectedExperiment?.name === exp.name
                  ? 'border-indigo-500 bg-indigo-950'
                  : 'border-slate-700 bg-slate-800 hover:border-slate-500'
              }`}
            >
              <span className="font-medium text-white text-sm">{exp.display_name}</span>
              <p className="text-xs text-slate-400 mt-0.5">
                {exp.data_channels.length} data channel{exp.data_channels.length !== 1 ? 's' : ''}
              </p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
