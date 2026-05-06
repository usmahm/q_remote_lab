import { useEffect, useRef, useState } from "react";
import { useAuthStore } from "../../store/authStore";
import { Skeleton } from "../ui/Skeleton";

interface Props {
  nodeId: string;
}

export function VideoFeed({ nodeId }: Props) {
  const token = useAuthStore((s) => s.token);
  const imgRef = useRef<HTMLImageElement>(null);
  const [offline, setOffline] = useState(false);
  const [loaded, setLoaded] = useState(false);

  // Revoke the image source on unmount so the browser aborts the
  // persistent MJPEG HTTP connection. Without this the browser keeps
  // the stream open even after the <img> leaves the DOM, consuming
  // server and user resources (and preventing other viewers on the Pi side).

  useEffect(() => {
    // Store the current reference in a variable
    const currentImgRef = imgRef.current;
    
    if (currentImgRef) {
      // Set the video stream URL
      currentImgRef.src = `${import.meta.env.VITE_API_URL}/stream/${nodeId}?token=${token}`;
    }

    return () => {
      if (currentImgRef) {
        currentImgRef.src = "";
      }
    };
  }, [nodeId, token]);

  if (offline) {
    return (
      <div className="w-full aspect-video rounded-xl bg-slate-800/60 border border-slate-700/50 flex flex-col items-center justify-center gap-2">
        <span className="text-slate-500 text-xs tracking-widest uppercase">
          Video unavailable
        </span>
      </div>
    );
  }

  return (
    <div className="relative w-full aspect-video rounded-xl overflow-hidden bg-slate-900 border border-slate-700/50">
      {!loaded && <Skeleton className="absolute inset-0 rounded-xl" />}
      <img
        ref={imgRef}
        src={`${import.meta.env.VITE_API_URL}/stream/${nodeId}?token=${token}`}
        onLoad={() => setLoaded(true)}
        onError={() => setOffline(true)}
        className={`w-full h-full object-cover transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}`}
        alt="Live camera feed"
      />
    </div>
  );
}
