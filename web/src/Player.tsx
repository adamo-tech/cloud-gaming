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
import { controlKey, decodeRumbleMessage, playRumble, rumbleKey } from "adamo/teleop";
import { PausedOverlay } from "./PausedOverlay";
import { ReconnectingOverlay } from "./ReconnectingOverlay";
import { useInputCapture, usePointerLocked } from "./useInputCapture";

const GAMEPAD_INDICES = [0, 1, 2, 3];

type PlayerProps = {
  robot: string;
  audioSession?: ComponentProps<typeof AdamoProvider>["session"];
  onConnectionChange: (isOpen: boolean) => void;
  onExit: () => void;
};

export function Player({ robot, audioSession, onConnectionChange, onExit }: PlayerProps) {
  const org = useOrg() ?? "";
  const isOnline = useRobotOnline(robot);
  const isLocked = usePointerLocked();
  const [stats, setStats] = useState<StreamStats | null>(null);
  const session = useSession();
  const hasOpened = useRef(false);
  const [audioRestartCount, setAudioRestartCount] = useState(0);
  const wasOpen = useRef(false);
  const [videoRestartCount, setVideoRestartCount] = useState(0);
  const [reconnectStartTime, setReconnectStartTime] = useState<number | null>(null);
  const display = usePublisher(org ? controlKey(org, robot, "json/display") : "", {
    reliability: Reliability.RELIABLE,
  });

  useEffect(() => {
    if (!display) return;
    const width = Math.round(Math.max(screen.width, screen.height) * devicePixelRatio);
    const height = Math.round(Math.min(screen.width, screen.height) * devicePixelRatio);
    void display.put(new TextEncoder().encode(JSON.stringify({ width, height })));
  }, [display]);

  useEffect(() => {
    const interval = setInterval(() => {
      const isOpen = session !== null && !session.isClosed?.();
      if (isOpen && hasOpened.current && !wasOpen.current) setVideoRestartCount((count) => count + 1);
      wasOpen.current = isOpen;
      hasOpened.current ||= isOpen;
      if (!hasOpened.current) return;
      onConnectionChange(isOpen);
      setReconnectStartTime((time) => (isOpen ? null : (time ?? Date.now())));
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

  useInputCapture(org, robot);
  useSubscription(org ? rumbleKey(org, robot) : "", (sample) => {
    playRumble(decodeRumbleMessage(sample.payload().toBytes()));
  });

  return (
    <div className="fixed inset-0 bg-black">
      <Stream
        key={videoRestartCount}
        robot={robot}
        track="screen"
        jitterMaxMs={0}
        robotOnline={isOnline}
        onStats={setStats}
        style={{ width: "100%", height: "100%" }}
      />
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
      {reconnectStartTime !== null ? (
        <ReconnectingOverlay startTime={reconnectStartTime} onExit={onExit} />
      ) : (
        !isLocked && <PausedOverlay robot={robot} isOnline={isOnline} stats={stats} onExit={onExit} />
      )}
    </div>
  );
}
