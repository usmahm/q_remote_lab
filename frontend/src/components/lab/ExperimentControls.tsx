import { useState } from 'react';
import { send } from '../../api/labSocket';
import { useLabStore } from '../../store/labStore';
import type { ExperimentInfo } from '../../types/messages';

interface Props {
  experiment: ExperimentInfo;
}

export function ExperimentControls({ experiment }: Props) {
  const experimentStatus = useLabStore((s) => s.experimentStatus);
  const isRunning = experimentStatus === 'running';

  const [params, setParams] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      Object.entries(experiment.params_schema).map(([k, v]) => [k, v.default])
    )
  );

  function handleStart() {
    send({ type: 'cmd_start_experiment', experiment_name: experiment.name, params });
  }

  function handleStop() {
    send({ type: 'cmd_stop_experiment' });
  }

  return (
    <div className="bg-slate-800/50 border border-slate-700/60 rounded-xl p-5 space-y-5">
      <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Parameters</h3>

      <div className="space-y-4">
        {Object.entries(experiment.params_schema).map(([key, schema]) => (
          <div key={key} className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-sm text-slate-300">{schema.label}</label>
              <span className="text-sm font-medium text-indigo-400 tabular-nums w-16 text-right">
                {schema.type === 'int' ? params[key] : params[key].toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={schema.min}
              max={schema.max}
              step={schema.type === 'int' ? 1 : (schema.max - schema.min) / 100}
              value={params[key]}
              onChange={(e) =>
                setParams((prev) => ({ ...prev, [key]: parseFloat(e.target.value) }))
              }
              disabled={isRunning}
              className="w-full h-1.5 rounded-full appearance-none cursor-pointer bg-slate-700
                [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5
                [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full
                [&::-webkit-slider-thumb]:bg-indigo-500 [&::-webkit-slider-thumb]:cursor-pointer
                disabled:opacity-40 disabled:cursor-not-allowed"
            />
            <div className="flex justify-between text-[10px] text-slate-600">
              <span>{schema.min}</span>
              <span>{schema.max}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="pt-1">
        {!isRunning ? (
          <button
            onClick={handleStart}
            className="w-full bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700
              text-white rounded-lg py-2.5 text-sm font-semibold
              transition-colors duration-150 focus:outline-none focus-visible:ring-2
              focus-visible:ring-indigo-400"
          >
            Run Experiment
          </button>
        ) : (
          <button
            onClick={handleStop}
            className="w-full bg-red-500/10 hover:bg-red-500/20 border border-red-500/30
              text-red-400 rounded-lg py-2.5 text-sm font-semibold
              transition-colors duration-150 focus:outline-none focus-visible:ring-2
              focus-visible:ring-red-400"
          >
            Stop Experiment
          </button>
        )}
      </div>
    </div>
  );
}
