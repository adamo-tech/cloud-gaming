import { useEffect, useRef, useState, type ComponentProps } from "react";
import {
  AdamoProvider,
  AudioStream,
  GamepadController,
  Reliability,
  Stream,
  useOrg,
  usePublisher,
  useRobotOnline,
  useSession,
  useSubscription,
  type StreamStats,
} from "adamo-react";
import type { StreamPlayerHandle } from "adamo/media";
import { controlKey, decodeRumbleMessage, playRumble, rumbleKey } from "adamo/teleop";
import { PausedOverlay } from "./PausedOverlay";
import { useInputCapture, usePointerLocked } from "./useInputCapture";

const GAMEPAD_INDICES = [0, 1, 2, 3];
const WEAK_CONNECTION_FRAME_GAP_MS = 400;
const WEAK_CONNECTION_HOLD_MS = 1000;

type PlayerProps = {
  robot: string;
  audioSession?: ComponentProps<typeof AdamoProvider>["session"];
  isReconnecting: boolean;
  onConnectionChange: (isOpen: boolean) => void;
  onExit: () => void;
};

export function Player({ robot, audioSession, isReconnecting, onConnectionChange, onExit }: PlayerProps) {
  const org = useOrg() ?? "";
  const isOnline = useRobotOnline(robot);
  const isLocked = usePointerLocked();
  const [stats, setStats] = useState<StreamStats | null>(null);
  const session = useSession();
  const hasOpened = useRef(false);
  const [audioRestartCount, setAudioRestartCount] = useState(0);
  const [videoPlayer, setVideoPlayer] = useState<StreamPlayerHandle | null>(null);
  const [isConnectionWeak, setIsConnectionWeak] = useState(false);
  const display = usePublisher(org ? controlKey(org, robot, "json/display") : "", {
    reliability: Reliability.RELIABLE,
  });

  useEffect(() => {
    if (!display) return;
    const width = Math.round(Math.max(screen.width, screen.height) * devicePixelRatio);
    const height = Math.round(Math.min(screen.width, screen.height) * devicePixelRatio);
    const message = new TextEncoder().encode(JSON.stringify({ width, height }));
    void display.put(message);
    const interval = setInterval(() => void display.put(message), 1000);
    return () => clearInterval(interval);
  }, [display]);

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
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") setAudioRestartCount((count) => count + 1);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  useEffect(() => {
    if (!videoPlayer) return;
    let weakUntil = 0;
    const interval = setInterval(() => {
      const frameGap = videoPlayer.getTimeSinceLastFrameMs();
      if (frameGap !== undefined && frameGap >= WEAK_CONNECTION_FRAME_GAP_MS) weakUntil = Date.now() + WEAK_CONNECTION_HOLD_MS;
      setIsConnectionWeak(Date.now() < weakUntil);
    }, 100);
    return () => clearInterval(interval);
  }, [videoPlayer]);

  useInputCapture(org, robot);
  useSubscription(org ? rumbleKey(org, robot) : "", (sample) => {
    playRumble(decodeRumbleMessage(sample.payload().toBytes()));
  });

  return (
    <div className="fixed inset-0 bg-black">
      {!isReconnecting && (
        <Stream
          robot={robot}
          track="screen"
          jitterMaxMs={0}
          robotOnline={isOnline}
          onStats={setStats}
          onPlayer={setVideoPlayer}
          style={{ width: "100%", height: "100%" }}
        />
      )}
      {audioSession ? (
        <AdamoProvider session={audioSession} org={org}>
          <AudioStream key={audioRestartCount} robot={robot} track="audio" />
        </AdamoProvider>
      ) : (
        <AudioStream key={audioRestartCount} robot={robot} track="audio" />
      )}
      {org &&
        GAMEPAD_INDICES.map((index) => (
          <GamepadController
            key={index}
            topic={`joy/${index}`}
            config={{ org, robotName: robot, deviceId: index, serializationFormat: "msgpack" }}
          />
        ))}
      {isConnectionWeak && !isReconnecting && (
        <div className="pointer-events-none absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-2 rounded-full bg-amber-400 px-3 py-1.5 text-xs font-medium text-black">
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M12 19.5h0" />
          </svg>
          Unstable connection
        </div>
      )}
      {!isReconnecting && !isLocked && <PausedOverlay robot={robot} isOnline={isOnline} stats={stats} onExit={onExit} />}
    </div>
  );
}
