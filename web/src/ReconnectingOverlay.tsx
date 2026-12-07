import { useEffect, useState } from "react";
import { usePointerLocked } from "./useInputCapture";

type ReconnectingOverlayProps = {
  startTime: number;
  onExit: () => void;
};

export function ReconnectingOverlay({ startTime, onExit }: ReconnectingOverlayProps) {
  const [now, setNow] = useState(Date.now);
  const isLocked = usePointerLocked();
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  const seconds = Math.floor((now - startTime) / 1000);
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/60 px-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-navy-900/40 p-8 text-center backdrop-blur-md">
        <h1 className="mb-2 font-serif text-2xl font-bold text-white">Your internet connection dropped</h1>
        <p className="mb-6 text-sm text-zinc-200">
          Retrying… <span className="font-mono">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>
        </p>
        {isLocked && <p className="mb-6 text-sm text-zinc-200">Press Esc to release the mouse.</p>}
        <button
          onClick={onExit}
          className="w-full rounded-lg bg-white/[0.1] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/[0.15]"
        >
          Back
        </button>
      </div>
    </div>
  );
}
