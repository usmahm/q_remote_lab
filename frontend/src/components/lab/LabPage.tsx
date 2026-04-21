import { MainWorkspace } from './MainWorkspace';
import { Sidebar } from './Sidebar';

export function LabPage() {
  return (
    <div className="flex h-screen overflow-hidden bg-slate-950">
      <Sidebar />
      <main className="flex-1 overflow-y-auto flex flex-col">
        <MainWorkspace />
      </main>
    </div>
  );
}
