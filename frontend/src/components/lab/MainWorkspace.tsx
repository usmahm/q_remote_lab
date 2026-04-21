import { useLabStore } from '../../store/labStore';
import { Skeleton } from '../ui/Skeleton';
import { DataPlot } from './DataPlot';
import { ExperimentControls } from './ExperimentControls';
import { ExperimentSelector } from './ExperimentSelector';
import { VideoFeed } from './VideoFeed';

function EmptyState() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center px-8 py-24">
      <div className="w-14 h-14 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center">
        <svg
          className="w-7 h-7 text-slate-600"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.5}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9.75 3.104v5.714a2.25 2.25 0 01-.659 1.591L5 14.5M9.75 3.104c-.251.023-.501.05-.75.082m.75-.082a24.301 24.301 0 014.5 0m0 0v5.714c0 .597.237 1.17.659 1.591L19.8 15.3M14.25 3.104c.251.023.501.05.75.082M19.8 15.3l-1.57.393A9.065 9.065 0 0112 15a9.065 9.065 0 00-6.23-.693L5 14.5m14.8.8l1.402 1.402c1.232 1.232.65 3.318-1.067 3.611A48.309 48.309 0 0112 21c-2.773 0-5.491-.235-8.135-.687-1.718-.293-2.3-2.379-1.067-3.61L5 14.5"
          />
        </svg>
      </div>
      <div>
        <p className="text-sm font-semibold text-slate-300">Select a node to begin</p>
        <p className="text-sm text-slate-500 mt-1 max-w-xs">
          Choose a lab node from the sidebar to claim a session and run experiments.
        </p>
      </div>
    </div>
  );
}

function ConnectingState() {
  return (
    <div className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 p-8 items-start">
      <div className="space-y-4">
        <Skeleton className="w-full aspect-video rounded-xl" />
        <Skeleton className="h-10 w-48 rounded" />
      </div>
      <div className="space-y-3">
        <Skeleton className="h-5 w-28 rounded" />
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
      </div>
    </div>
  );
}

export function MainWorkspace() {
  const selectedNodeId = useLabStore((s) => s.selectedNodeId);
  const sessionStatus = useLabStore((s) => s.sessionStatus);
  const selectedExperiment = useLabStore((s) => s.selectedExperiment);

  if (!selectedNodeId) return <EmptyState />;

  if (sessionStatus === 'connecting') return <ConnectingState />;

  if (sessionStatus === 'error') {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-sm text-red-400">Connection failed. Select a node to retry.</p>
      </div>
    );
  }

  return (
    <div className="flex-1 grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 p-8 items-start">
      {/* Left column: video + chart */}
      <div className="space-y-5">
        <VideoFeed nodeId={selectedNodeId} />
        {selectedExperiment && <DataPlot channels={selectedExperiment.data_channels} />}
      </div>

      {/* Right column: experiment selector + controls */}
      <div className="space-y-5">
        <ExperimentSelector />
        {selectedExperiment && <ExperimentControls experiment={selectedExperiment} />}
      </div>
    </div>
  );
}
