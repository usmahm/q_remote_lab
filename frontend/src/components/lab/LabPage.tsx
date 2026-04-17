import { disconnect } from '../../api/labSocket';
import { useAuthStore } from '../../store/authStore';
import { useLabStore } from '../../store/labStore';
import { DataPlot } from './DataPlot';
import { ExperimentControls } from './ExperimentControls';
import { ExperimentSelector } from './ExperimentSelector';
import { NodeSelector } from './NodeSelector';
import { SessionStatus } from './SessionStatus';
import { VideoFeed } from './VideoFeed';

export function LabPage() {
  const userName = useAuthStore((s) => s.userName);
  const logout = useAuthStore((s) => s.logout);
  const selectedNodeId = useLabStore((s) => s.selectedNodeId);
  const sessionStatus = useLabStore((s) => s.sessionStatus);
  const selectedExperiment = useLabStore((s) => s.selectedExperiment);

  function handleLogout() {
    disconnect();
    logout();
  }

  const hasClaimed = sessionStatus === 'claimed';

  return (
    <div className="min-h-screen bg-slate-900">
      {/* Header */}
      <header className="bg-slate-800 border-b border-slate-700 px-6 py-3 flex items-center justify-between">
        <h1 className="text-lg font-bold text-white">Q Remote Lab</h1>
        <div className="flex items-center gap-4">
          <span className="text-sm text-slate-400">Welcome, {userName}</span>
          <button
            onClick={handleLogout}
            className="text-sm text-slate-400 hover:text-white transition-colors"
          >
            Logout
          </button>
        </div>
      </header>

      {/* Main layout */}
      <main className="max-w-7xl mx-auto p-6 grid gap-6 lg:grid-cols-[300px_1fr]">
        {/* Left column: video + session status */}
        <aside className="space-y-4">
          {selectedNodeId && hasClaimed && (
            <VideoFeed nodeId={selectedNodeId} />
          )}
          {!hasClaimed && !selectedNodeId && (
            <div className="w-full aspect-video bg-slate-800 rounded-xl flex items-center justify-center text-slate-600 text-sm">
              Select a node to begin
            </div>
          )}
          <SessionStatus />
        </aside>

        {/* Right column: node selector + experiment panel */}
        <section className="space-y-6">
          <NodeSelector />

          {hasClaimed && (
            <ExperimentSelector />
          )}

          {hasClaimed && selectedExperiment && (
            <>
              <ExperimentControls experiment={selectedExperiment} />
              <DataPlot channels={selectedExperiment.data_channels} />
            </>
          )}
        </section>
      </main>
    </div>
  );
}
