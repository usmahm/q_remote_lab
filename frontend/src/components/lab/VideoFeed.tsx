import { useState } from 'react';
import { useAuthStore } from '../../store/authStore';

interface Props {
  nodeId: string;
}

export function VideoFeed({ nodeId }: Props) {
  const token = useAuthStore((s) => s.token);
  const [offline, setOffline] = useState(false);

  if (offline) {
    return (
      <div className="w-full aspect-video bg-slate-800 rounded-xl flex items-center justify-center text-slate-500 text-sm">
        Video unavailable
      </div>
    );
  }

  return (
    <img
      src={`${import.meta.env.VITE_API_URL}/stream/${nodeId}?token=${token}`}
      onError={() => setOffline(true)}
      className="w-full rounded-xl object-cover bg-slate-800"
      alt="Live camera feed"
    />
  );
}
