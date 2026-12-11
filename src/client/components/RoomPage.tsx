import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Link2,
  Play,
  Users,
  Wifi,
  WifiOff,
} from "lucide-react";
import { parseYouTubeInput } from "../../shared/youtube";
import { useRoomSocket } from "../hooks/useRoomSocket";
import { ControlBar } from "./ControlBar";
import {
  type PlayerTelemetry,
  YouTubePlayer,
  type YouTubePlayerHandle,
} from "./YouTubePlayer";

interface RoomPageProps {
  roomId: string;
  displayName: string;
  onDisplayNameChange: (name: string) => void;
  onLeave: () => void;
}

const INITIAL_TELEMETRY: PlayerTelemetry = {
  currentTime: 0,
  duration: 0,
  isLive: false,
  availableRates: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2],
  driftMs: 0,
  ready: false,
  joinedAudio: false,
};

export function RoomPage({
  roomId,
  displayName,
  onDisplayNameChange,
  onLeave,
}: RoomPageProps) {
  const {
    status,
    participantId,
    playback,
    lastUpdate,
    participants,
    latencyMs,
    errorMessage,
    getServerNow,
    loadVideo,
    play,
    pause,
    seek,
    setRate,
    jumpToLive,
    rename,
    requestSync,
  } = useRoomSocket(roomId, displayName);

  const playerRef = useRef<YouTubePlayerHandle | null>(null);
  const [urlInput, setUrlInput] = useState("");
  const [urlError, setUrlError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [telemetry, setTelemetry] = useState<PlayerTelemetry>(INITIAL_TELEMETRY);
  const [toast, setToast] = useState<string | null>(null);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState(displayName);

  useEffect(() => {
    setNameDraft(displayName);
  }, [displayName]);

  // Brief subtle toast when someone else changes playback
  useEffect(() => {
    if (!lastUpdate) return;
    if (
      lastUpdate.actorId === participantId ||
      lastUpdate.actorId === "system" ||
      lastUpdate.action === "meta"
    ) {
      return;
    }

    const labelMap: Record<string, string> = {
      load: `${lastUpdate.actorName} loaded a video`,
      play: `${lastUpdate.actorName} played`,
      pause: `${lastUpdate.actorName} paused`,
      seek: `${lastUpdate.actorName} seeked`,
      rate: `${lastUpdate.actorName} set speed to ${lastUpdate.playback.playbackRate}x`,
      live: `${lastUpdate.actorName} synced to live`,
    };

    const text = labelMap[lastUpdate.action];
    if (!text) return;

    setToast(text);
    const timer = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(timer);
  }, [lastUpdate, participantId]);

  // Spacebar toggles play/pause when not typing in an input
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === "Space" && playback.videoId) {
        e.preventDefault();
        const t = playerRef.current?.getCurrentTime() ?? 0;
        if (playback.isPlaying) {
          pause(t);
        } else {
          playerRef.current?.unlockAudio();
          play(t);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [playback.videoId, playback.isPlaying, play, pause]);

  const handleLoadUrl = (e: FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    const parsed = parseYouTubeInput(urlInput);
    if (!parsed) {
      setUrlError("Enter a valid YouTube video, live stream, Shorts link, or video ID.");
      return;
    }
    playerRef.current?.unlockAudio();
    loadVideo(parsed.videoId, parsed.startTime);
    setUrlInput("");
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      const input = document.createElement("input");
      input.value = window.location.href;
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      document.body.removeChild(input);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleRenameSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = nameDraft.trim();
    if (!cleaned) return;
    onDisplayNameChange(cleaned);
    rename(cleaned);
    setViewersOpen(false);
  };

  const handlePlay = useCallback(() => {
    playerRef.current?.unlockAudio();
    play(playerRef.current?.getCurrentTime() ?? 0);
  }, [play]);

  const handlePause = useCallback(() => {
    pause(playerRef.current?.getCurrentTime() ?? 0);
  }, [pause]);

  const handleSeek = useCallback(
    (seconds: number) => {
      playerRef.current?.unlockAudio();
      seek(seconds);
    },
    [seek],
  );

  const handleRateChange = useCallback(
    (rate: number) => {
      playerRef.current?.unlockAudio();
      setRate(rate, playerRef.current?.getCurrentTime() ?? 0);
    },
    [setRate],
  );

  const handleResync = useCallback(() => {
    requestSync();
    playerRef.current?.resyncNow();
  }, [requestSync]);

  return (
    <div className="min-h-screen flex flex-col bg-zinc-950 text-zinc-100">
      {/* Slim Navbar */}
      <header className="sticky top-0 z-20 border-b border-white/10 bg-zinc-950/90 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 py-2.5 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onLeave}
            className="inline-flex items-center gap-2 text-sm font-semibold tracking-tight text-white hover:text-rose-300 transition cursor-pointer shrink-0"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500 text-white">
              <Play className="h-3.5 w-3.5 fill-current ml-0.5" />
            </span>
            <span className="hidden sm:inline">Watch</span>
          </button>

          {/* URL Bar */}
          <form onSubmit={handleLoadUrl} className="flex-1 min-w-[200px] flex items-center gap-2">
            <div className="relative flex-1">
              <Link2 className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (urlError) setUrlError(null);
                }}
                placeholder="Paste YouTube URL or live stream…"
                className="w-full rounded-xl bg-zinc-900 pl-9 pr-3 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 ring-1 ring-white/10 focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
            </div>
            <button
              type="submit"
              disabled={!urlInput.trim()}
              className="rounded-xl bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-white disabled:opacity-40 disabled:pointer-events-none cursor-pointer shrink-0"
            >
              Load
            </button>
          </form>

          {/* Room Link + Viewers Popover + Connection */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCopyInvite}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-white/10 transition hover:bg-zinc-800 cursor-pointer"
              title="Copy room link"
            >
              <span className="font-mono text-zinc-400">#{roomId}</span>
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-zinc-500" />
              )}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setViewersOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 ring-1 ring-white/10 transition hover:bg-zinc-800 cursor-pointer tabular-nums"
                title="People in this room"
              >
                <Users className="h-3.5 w-3.5 text-zinc-400" />
                <span>{participants.length}</span>
              </button>

              {viewersOpen && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setViewersOpen(false)}
                  />
                  <div className="absolute right-0 top-full mt-2 z-30 w-60 rounded-xl bg-zinc-900 p-3 shadow-2xl ring-1 ring-white/15 space-y-3">
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {participants.map((p) => (
                        <div
                          key={p.id}
                          className="flex items-center gap-2 text-xs text-zinc-200"
                        >
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: p.color }}
                          />
                          <span className="truncate">{p.name}</span>
                          {p.id === participantId && (
                            <span className="text-[10px] text-zinc-500">(you)</span>
                          )}
                        </div>
                      ))}
                    </div>

                    <form
                      onSubmit={handleRenameSubmit}
                      className="border-t border-white/10 pt-2.5 flex items-center gap-1.5"
                    >
                      <input
                        type="text"
                        maxLength={28}
                        value={nameDraft}
                        onChange={(e) => setNameDraft(e.target.value)}
                        placeholder="Your name"
                        className="flex-1 min-w-0 rounded-lg bg-zinc-950 px-2.5 py-1 text-xs text-zinc-100 ring-1 ring-white/10 focus:outline-none focus:ring-rose-500"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-zinc-800 px-2 py-1 text-xs text-zinc-200 hover:bg-zinc-700 cursor-pointer"
                      >
                        Save
                      </button>
                    </form>
                  </div>
                </>
              )}
            </div>

            <div
              className="inline-flex items-center justify-center rounded-xl bg-zinc-900 px-2 py-1.5 ring-1 ring-white/10"
              title={
                status === "connected"
                  ? `Connected${latencyMs !== null ? ` (${latencyMs}ms)` : ""}`
                  : "Reconnecting…"
              }
            >
              {status === "connected" ? (
                <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-amber-400 animate-pulse" />
              )}
            </div>
          </div>
        </div>

        {(urlError || errorMessage) && (
          <div className="mx-auto max-w-6xl px-4 pb-2">
            <p className="text-xs text-rose-400">{urlError ?? errorMessage}</p>
          </div>
        )}
      </header>

      {/* Centered Minimal Theater */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 space-y-3">
        <div className="relative">
          <YouTubePlayer
            ref={playerRef}
            playback={playback}
            lastUpdate={lastUpdate}
            getServerNow={getServerNow}
            onLocalPlay={play}
            onLocalPause={pause}
            onLocalSeek={seek}
            onLocalRateChange={setRate}
            onTelemetry={setTelemetry}
          />

          {toast && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 z-20 rounded-full bg-zinc-950/90 px-3 py-1 text-xs text-zinc-200 ring-1 ring-white/15 backdrop-blur">
              {toast}
            </div>
          )}
        </div>

        <ControlBar
          playback={playback}
          telemetry={telemetry}
          onPlay={handlePlay}
          onPause={handlePause}
          onSeek={handleSeek}
          onRateChange={handleRateChange}
          onJumpToLive={jumpToLive}
          onResync={handleResync}
        />

        {playback.videoId && (
          <div className="flex items-center justify-between gap-3 px-1">
            <h1 className="text-sm font-medium text-zinc-300 truncate">
              {playback.videoTitle ?? `YouTube (${playback.videoId})`}
            </h1>
            <a
              href={`https://www.youtube.com/watch?v=${playback.videoId}`}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 text-xs text-zinc-500 hover:text-zinc-300 transition"
            >
              YouTube ↗
            </a>
          </div>
        )}
      </main>
    </div>
  );
}
