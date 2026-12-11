import { useState } from "react";
import {
  Gauge,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import { PLAYBACK_RATES, type PlaybackState } from "../../shared/protocol";
import { formatTime } from "../../shared/youtube";
import type { PlayerTelemetry } from "./YouTubePlayer";

interface ControlBarProps {
  playback: PlaybackState;
  telemetry: PlayerTelemetry;
  onPlay: () => void;
  onPause: () => void;
  onSeek: (seconds: number) => void;
  onRateChange: (rate: number) => void;
  onJumpToLive: () => void;
  onResync: () => void;
}

export function ControlBar({
  playback,
  telemetry,
  onPlay,
  onPause,
  onSeek,
  onRateChange,
  onJumpToLive,
  onResync,
}: ControlBarProps) {
  const [draggingTime, setDraggingTime] = useState<number | null>(null);
  const [speedMenuOpen, setSpeedMenuOpen] = useState(false);

  const hasVideo = Boolean(playback.videoId);
  const duration = Math.max(0, telemetry.duration);
  const displayTime = draggingTime ?? telemetry.currentTime;
  const progressPct = duration > 0 ? Math.min(100, (displayTime / duration) * 100) : 0;

  const absDriftMs = Math.abs(telemetry.driftMs);
  const syncLabel = !hasVideo
    ? "Idle"
    : telemetry.isLive
      ? "Live Stream"
      : !playback.isPlaying
        ? "Paused in sync"
        : absDriftMs < 600
          ? "In sync"
          : `Drift ${(absDriftMs / 1000).toFixed(1)}s`;

  const syncDotClass = !hasVideo
    ? "bg-zinc-600"
    : telemetry.isLive
      ? "bg-rose-500 animate-pulse"
      : absDriftMs < 600 || !playback.isPlaying
        ? "bg-emerald-400"
        : "bg-amber-400";

  return (
    <div className="rounded-2xl bg-zinc-900/80 p-3.5 ring-1 ring-white/10 backdrop-blur space-y-3">
      {/* Synced timeline scrubber (hidden for live streams — seeking disabled) */}
      {!telemetry.isLive && (
        <div className="flex items-center gap-3">
          <span className="w-12 text-right font-mono text-xs text-zinc-400 tabular-nums">
            {formatTime(displayTime)}
          </span>

          <div className="relative flex-1 flex items-center">
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.5}
              disabled={!hasVideo || duration <= 0}
              value={Math.min(displayTime, duration || 100)}
              onChange={(e) => setDraggingTime(Number(e.target.value))}
              onMouseUp={() => {
                if (draggingTime !== null) {
                  onSeek(draggingTime);
                  setDraggingTime(null);
                }
              }}
              onTouchEnd={() => {
                if (draggingTime !== null) {
                  onSeek(draggingTime);
                  setDraggingTime(null);
                }
              }}
              onKeyUp={(e) => {
                if (
                  draggingTime !== null &&
                  (e.key === "ArrowLeft" || e.key === "ArrowRight")
                ) {
                  onSeek(draggingTime);
                  setDraggingTime(null);
                }
              }}
              style={{
                background: `linear-gradient(to right, #f43f5e ${progressPct}%, rgb(63 63 70 / 0.7) ${progressPct}%)`,
              }}
              className="sync-slider w-full h-1.5 rounded-full disabled:opacity-40"
              aria-label="Synced video timeline"
            />
          </div>

          <span className="w-12 font-mono text-xs text-zinc-400 tabular-nums">
            {formatTime(duration)}
          </span>
        </div>
      )}

      {/* Buttons row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {/* Play / Pause */}
          <button
            type="button"
            disabled={!hasVideo}
            onClick={playback.isPlaying ? onPause : onPlay}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-3.5 py-2 text-sm font-medium text-white shadow-sm shadow-rose-500/20 transition hover:bg-rose-400 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
          >
            {playback.isPlaying ? (
              <>
                <Pause className="h-4 w-4 fill-current" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" />
                <span>Play</span>
              </>
            )}
          </button>

          {telemetry.isLive ? (
            /* Live stream: seeking disabled, only Seek to Live */
            <button
              type="button"
              onClick={onJumpToLive}
              title="Seek everyone to the live edge at 1x speed"
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-300 ring-1 ring-rose-500/30 transition hover:bg-rose-500/25 cursor-pointer"
            >
              <Radio className="h-3.5 w-3.5 animate-pulse" />
              <span>Seek to Live</span>
            </button>
          ) : (
            /* VOD: -10s / +10s seek buttons */
            <>
              <button
                type="button"
                disabled={!hasVideo}
                onClick={() => onSeek(Math.max(0, telemetry.currentTime - 10))}
                title="Rewind 10 seconds for everyone"
                className="inline-flex items-center gap-1 rounded-xl bg-zinc-800 px-2.5 py-2 text-xs font-medium text-zinc-200 ring-1 ring-white/5 transition hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>10s</span>
              </button>

              <button
                type="button"
                disabled={!hasVideo}
                onClick={() =>
                  onSeek(
                    duration > 0
                      ? Math.min(duration, telemetry.currentTime + 10)
                      : telemetry.currentTime + 10,
                  )
                }
                title="Forward 10 seconds for everyone"
                className="inline-flex items-center gap-1 rounded-xl bg-zinc-800 px-2.5 py-2 text-xs font-medium text-zinc-200 ring-1 ring-white/5 transition hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              >
                <span>10s</span>
                <RotateCw className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Speed selector */}
          <div className="relative">
            <button
              type="button"
              disabled={!hasVideo}
              onClick={() => setSpeedMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-100 ring-1 ring-white/10 transition hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
              title="Change playback speed for everyone"
            >
              <Gauge className="h-3.5 w-3.5 text-rose-400" />
              <span className="tabular-nums">{playback.playbackRate}x</span>
            </button>

            {speedMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setSpeedMenuOpen(false)}
                />
                <div className="absolute right-0 bottom-full z-30 mb-2 w-44 rounded-xl bg-zinc-900 p-1.5 shadow-2xl ring-1 ring-white/15">
                  <div className="px-2 py-1 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                    Playback Speed
                  </div>
                  <div className="grid grid-cols-2 gap-1 mt-1">
                    {PLAYBACK_RATES.map((rate) => {
                      const supported =
                        telemetry.availableRates.length === 0 ||
                        telemetry.availableRates.includes(rate);
                      const active = Math.abs(playback.playbackRate - rate) < 0.01;
                      return (
                        <button
                          key={rate}
                          type="button"
                          disabled={!supported}
                          onClick={() => {
                            onRateChange(rate);
                            setSpeedMenuOpen(false);
                          }}
                          title={
                            supported
                              ? `Set speed to ${rate}x`
                              : "Unavailable at live edge"
                          }
                          className={`rounded-lg px-2 py-1.5 text-xs font-medium tabular-nums transition cursor-pointer ${
                            active
                              ? "bg-rose-500 text-white"
                              : supported
                                ? "bg-zinc-800/80 text-zinc-200 hover:bg-zinc-700"
                                : "bg-zinc-900 text-zinc-600 cursor-not-allowed"
                          }`}
                        >
                          {rate}x
                        </button>
                      );
                    })}
                  </div>
                  {telemetry.isLive && (
                    <p className="mt-1.5 px-1.5 text-[10px] leading-snug text-zinc-400">
                      On live streams, YouTube allows &gt;1x only when behind the live edge.
                    </p>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Resync button (VOD only; live streams use Seek to Live) */}
          {!telemetry.isLive && (
            <button
              type="button"
              disabled={!hasVideo}
              onClick={onResync}
              title="Force resync your player to the room"
              className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-200 ring-1 ring-white/10 transition hover:bg-zinc-700 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Resync</span>
            </button>
          )}

          {/* Sync status indicator */}
          <div className="hidden md:flex items-center gap-1.5 rounded-xl bg-zinc-950/70 px-2.5 py-2 text-xs text-zinc-400 ring-1 ring-white/5">
            <span className={`h-2 w-2 rounded-full ${syncDotClass}`} />
            <span>{syncLabel}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
