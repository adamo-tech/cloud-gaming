import { useEffect, useRef, useState, type ReactNode } from "react";
import { Reliability, useOrg, usePublisher, useRobotOnline, useSession, useSubscription } from "adamo-react";
import { controlKey } from "adamo/teleop";
import { PLAYER_ID } from "./playerId";
import { useReleasedPointer } from "./useInputCapture";

const HEARTBEAT_INTERVAL_MS = 500;
const ANSWER_TIMEOUT_MS = 3000;

type SinglePlayerGateProps = {
  robot: string;
  onConnectionChange: (isOpen: boolean) => void;
  onExit: () => void;
  children: ReactNode;
};

export function SinglePlayerGate({ robot, onConnectionChange, onExit, children }: SinglePlayerGateProps) {
  const org = useOrg() ?? "";
  const isOnline = useRobotOnline(robot);
  const session = useSession();
  const hasOpened = useRef(false);
  const heartbeat = usePublisher(org ? controlKey(org, robot, `json/player/${PLAYER_ID}`) : "", {
    reliability: Reliability.RELIABLE,
  });
  const [activePlayerId, setActivePlayerId] = useState<string | null>(null);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [isUnanswered, setIsUnanswered] = useState(false);
  const isActive = activePlayerId === PLAYER_ID;

  useSubscription(org ? `adamo/${org}/${robot}/feedback/player` : "", (sample) => {
    setActivePlayerId(new TextDecoder().decode(sample.payload().toBytes()));
  });

  const sendHeartbeat = (isTakeover: boolean) => {
    const width = Math.round(Math.max(screen.width, screen.height) * devicePixelRatio);
    const height = Math.round(Math.min(screen.width, screen.height) * devicePixelRatio);
    void heartbeat?.put(new TextEncoder().encode(JSON.stringify({ takeover: isTakeover, width, height })));
  };

  useEffect(() => {
    const interval = setInterval(() => {
      const isOpen = session !== null && !session.isClosed?.();
      hasOpened.current ||= isOpen;
      if (!hasOpened.current) return;
      onConnectionChange(isOpen);
    }, 250);
    return () => clearInterval(interval);
  }, [session]);

  useEffect(() => {
    if (!heartbeat) return;
    sendHeartbeat(false);
    const interval = setInterval(() => sendHeartbeat(false), HEARTBEAT_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [heartbeat]);

  useEffect(() => {
    if (isActive) setHasPlayed(true);
  }, [isActive]);

  useEffect(() => {
    const timeout = setTimeout(() => setIsUnanswered(true), ANSWER_TIMEOUT_MS);
    return () => clearTimeout(timeout);
  }, []);

  const isBlocked = activePlayerId !== null && !isActive;
  const isWaiting = activePlayerId === null && isUnanswered;
  useReleasedPointer(isBlocked || isWaiting);

  if (isActive) return children;
  if (isWaiting)
    return (
      <Card
        title={isOnline === false ? "The gaming PC is offline" : "Waiting for the gaming PC…"}
        detail={`Check that the host is running, up to date and named ${robot}.`}
        onExit={onExit}
      />
    );
  if (!isBlocked)
    return <div className="fixed inset-0 flex items-center justify-center bg-black text-zinc-200">Connecting…</div>;
  return (
    <Card
      title={hasPlayed ? "Someone else took control" : "Someone is already playing"}
      detail={
        hasPlayed
          ? "Your stream stopped because another player took over."
          : "Close the other player, or take over to play here."
      }
      onTakeOver={() => sendHeartbeat(true)}
      onExit={onExit}
    />
  );
}

type CardProps = {
  title: string;
  detail: string;
  onTakeOver?: () => void;
  onExit: () => void;
};

function Card({ title, detail, onTakeOver, onExit }: CardProps) {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-black px-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-navy-900/40 p-8 text-center backdrop-blur-md">
        <h1 className="mb-2 font-serif text-2xl font-bold text-white">{title}</h1>
        <p className="mb-6 text-sm text-zinc-200">{detail}</p>
        {onTakeOver && (
          <button
            onClick={onTakeOver}
            className="mb-3 w-full rounded-lg bg-white px-4 py-2.5 text-sm font-medium text-gray-800 transition-colors hover:bg-gray-100"
          >
            Take over
          </button>
        )}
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
