import { useEffect, useState, type ReactNode } from "react";
import { Reliability, useOrg, usePublisher, useSubscription } from "adamo-react";
import { controlKey } from "adamo/teleop";
import { leavePlay } from "./play";

const PLAYER_ID = crypto.randomUUID();
const HEARTBEAT_INTERVAL_MS = 500;

type SinglePlayerGateProps = {
  robot: string;
  onExit: () => void;
  children: ReactNode;
};

export function SinglePlayerGate({ robot, onExit, children }: SinglePlayerGateProps) {
  const org = useOrg() ?? "";
  const heartbeat = usePublisher(org ? controlKey(org, robot, "json/player") : "", {
    reliability: Reliability.RELIABLE,
  });
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null);
  const [hasPlayed, setHasPlayed] = useState(false);
  const isActive = activePlayerId === PLAYER_ID;

  useSubscription(org ? `adamo/${org}/${robot}/feedback/player` : "", (sample) => {
    setActivePlayerId(new TextDecoder().decode(sample.payload().toBytes()));
  });

  const sendHeartbeat = (isTakeover: boolean) => {
    void heartbeat?.put(new TextEncoder().encode(JSON.stringify({ id: PLAYER_ID, takeover: isTakeover })));
  };

  useEffect(() => {
    if (!heartbeat) return;
    const interval = setInterval(() => sendHeartbeat(false), HEARTBEAT_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [heartbeat]);

  useEffect(() => {
    if (isActive) setHasPlayed(true);
    else if (hasPlayed) leavePlay();
  }, [isActive]);

  if (isActive) return children;
  if (activePlayerId === null) return null;
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black px-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-navy-900/40 p-8 text-center backdrop-blur-md">
        <h1 className="mb-2 font-serif text-2xl font-bold text-white">
          {hasPlayed ? "Someone else took control" : "Someone is already playing"}
        </h1>
        <p className="mb-6 text-sm text-zinc-200">
          {hasPlayed
            ? "Your stream stopped because another player took over."
            : "Close the other player, or take over to play here."}
        </p>
        <button
          onClick={() => sendHeartbeat(true)}
          className="mb-3 w-full rounded-lg bg-white px-4 py-2.5 text-sm font-medium text-gray-800 transition-colors hover:bg-gray-100"
        >
          Take over
        </button>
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
