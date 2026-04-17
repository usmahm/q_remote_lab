import { useState } from 'react';
import { send } from '../../api/labSocket';
import { useLabStore } from '../../store/labStore';
import type { ExperimentInfo } from '../../types/messages';

interface Props {
  experiment: ExperimentInfo;
}

export function ExperimentControls({ experiment }: Props) {
  const experimentStatus = useLabStore((s) => s.experimentStatus);

  const [params, setParams] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      Object.entries(experiment.params_schema).map(([k, v]) => [k, v.default])
    )
  );

  function handleStart() {
    send({
      type: 'cmd_start_experiment',
      experiment_name: experiment.name,
      params,
    });
  }

  function handleStop() {
    send({ type: 'cmd_stop_experiment' });
  }

  return (
    <div className="bg-slate-800 rounded-xl p-4">
      <h3 className="text-sm font-semibold text-slate-300 mb-3">Parameters</h3>
      <div className="grid grid-cols-2 gap-3 mb-4">
        {Object.entries(experiment.params_schema).map(([key, schema]) => (
          <div key={key}>
            <label className="block text-xs text-slate-400 mb-1">{schema.label}</label>
            <input
              type="number"
              min={schema.min}
              max={schema.max}
              step={schema.type === 'int' ? 1 : 'any'}
              value={params[key]}
              onChange={(e) =>
                setParams((prev) => ({ ...prev, [key]: parseFloat(e.target.value) }))
              }
              disabled={experimentStatus === 'running'}
              className="w-full bg-slate-700 rounded-lg px-3 py-1.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50"
            />
            <span className="text-xs text-slate-500">
              {schema.min} – {schema.max}
            </span>
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        {experimentStatus !== 'running' ? (
          <button
            onClick={handleStart}
            className="flex-1 bg-green-700 hover:bg-green-600 text-white rounded-lg py-2 text-sm font-medium transition-colors"
          >
            Start
          </button>
        ) : (
          <button
            onClick={handleStop}
            className="flex-1 bg-red-700 hover:bg-red-600 text-white rounded-lg py-2 text-sm font-medium transition-colors"
          >
            Stop
          </button>
        )}
      </div>
    </div>
  );
}
