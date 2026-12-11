import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { Play, Radio, Tv2, Volume2 } from "lucide-react";
import type { PlaybackState } from "../../shared/protocol";
import { computeExpectedTime } from "../../shared/youtube";
import type { PlaybackUpdateEvent } from "../hooks/useRoomSocket";

// Minimal ambient typing for the YouTube IFrame Player API
interface YTPlayerInstance {
  loadVideoById(options: { videoId: string; startSeconds?: number }): void;
  cueVideoById(options: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  getPlaybackRate(): number;
  setPlaybackRate(rate: number): void;
  getAvailablePlaybackRates(): number[];
  getVideoData?: () => { video_id?: string; title?: string; isLive?: boolean };
  isMuted(): boolean;
  unMute(): void;
  destroy(): void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { target: YTPlayerInstance; data: number }) => void;
        onPlaybackRateChange?: (event: { target: YTPlayerInstance; data: number }) => void;
        onError?: (event: { target: YTPlayerInstance; data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Window unavailable"));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        reject(new Error("YouTube IFrame API failed to initialize"));
      }
    };

    const existing = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]',
    );
    if (!existing) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => reject(new Error("Failed to load YouTube IFrame API"));
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export interface PlayerTelemetry {
  currentTime: number;
  duration: number;
  isLive: boolean;
  availableRates: number[];
  driftMs: number;
  ready: boolean;
  joinedAudio: boolean;
}

export interface YouTubePlayerHandle {
  getCurrentTime: () => number;
  resyncNow: () => void;
  unlockAudio: () => void;
}

interface YouTubePlayerProps {
  playback: PlaybackState;
  lastUpdate: PlaybackUpdateEvent | null;
  getServerNow: () => number;
  onLocalPlay: (time: number) => void;
  onLocalPause: (time: number) => void;
  onLocalSeek: (time: number) => void;
  onLocalRateChange: (rate: number, time: number) => void;
  onTelemetry: (telemetry: PlayerTelemetry) => void;
}

function detectIsLive(player: YTPlayerInstance): boolean {
  try {
    if (player.getVideoData?.()?.isLive) return true;
    const state = player.getPlayerState();
    const dur = player.getDuration();
    return state === 1 && dur === 0;
  } catch {
    return false;
  }
}

export const YouTubePlayer = forwardRef<YouTubePlayerHandle, YouTubePlayerProps>(
  function YouTubePlayer(
    {
      playback,
      lastUpdate,
      getServerNow,
      onLocalPlay,
      onLocalPause,
      onLocalSeek,
      onLocalRateChange,
      onTelemetry,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const playerRef = useRef<YTPlayerInstance | null>(null);
    const [playerReady, setPlayerReady] = useState(false);
    const [joinedAudio, setJoinedAudio] = useState(false);
    const [ytError, setYtError] = useState<string | null>(null);

    // Keep latest props in refs for YT event callbacks
    const playbackRef = useRef(playback);
    playbackRef.current = playback;
    const joinedAudioRef = useRef(joinedAudio);
    joinedAudioRef.current = joinedAudio;
    const getServerNowRef = useRef(getServerNow);
    getServerNowRef.current = getServerNow;

    const callbacksRef = useRef({
      onLocalPlay,
      onLocalPause,
      onLocalSeek,
      onLocalRateChange,
      onTelemetry,
    });
    callbacksRef.current = {
      onLocalPlay,
      onLocalPause,
      onLocalSeek,
      onLocalRateChange,
      onTelemetry,
    };

    const loadedVideoIdRef = useRef<string | null>(null);
    const lastLiveNonceRef = useRef<number>(0);
    const suppressUntilRef = useRef<number>(0);
    const pauseDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const suppressRemoteEcho = useCallback((ms = 1000) => {
      suppressUntilRef.current = Math.max(suppressUntilRef.current, Date.now() + ms);
    }, []);

    const safeGetTime = useCallback((): number => {
      const p = playerRef.current;
      if (!p) return computeExpectedTime(playbackRef.current, getServerNowRef.current());
      try {
        const t = p.getCurrentTime();
        return Number.isFinite(t) && t >= 0 ? t : 0;
      } catch {
        return 0;
      }
    }, []);

    const applyPlaybackToPlayer = useCallback(
      (state: PlaybackState, options?: { forceSeek?: boolean; isLiveJump?: boolean }) => {
        const player = playerRef.current;
        if (!player || !state.videoId) return;

        setYtError(null);
        const expected = computeExpectedTime(state, getServerNowRef.current());
        const videoChanged = loadedVideoIdRef.current !== state.videoId;

        if (videoChanged) {
          loadedVideoIdRef.current = state.videoId;
          suppressRemoteEcho(1500);
          // Omit startSeconds when starting at 0 so live streams land on the live edge
          const loadOpts =
            expected > 1
              ? { videoId: state.videoId, startSeconds: expected }
              : { videoId: state.videoId };
          if (state.isPlaying && joinedAudioRef.current) {
            player.loadVideoById(loadOpts);
          } else {
            player.cueVideoById(loadOpts);
          }
          try {
            player.setPlaybackRate(state.playbackRate);
          } catch {
            // Some videos apply rate once playback starts
          }
          return;
        }

        if (!joinedAudioRef.current) {
          // Wait until user clicks "Join & Sync" overlay so browser allows audio
          return;
        }

        suppressRemoteEcho(1100);

        if (options?.isLiveJump) {
          try {
            player.setPlaybackRate(1);
            const dur = player.getDuration();
            if (Number.isFinite(dur) && dur > 0) {
              player.seekTo(dur, true);
              player.playVideo();
            } else {
              // Non-DVR live stream: reload to snap to live edge
              player.loadVideoById({ videoId: state.videoId });
            }
          } catch {
            // ignore
          }
          return;
        }

        // Apply playback rate
        try {
          const currentRate = player.getPlaybackRate();
          if (Math.abs(currentRate - state.playbackRate) > 0.01) {
            player.setPlaybackRate(state.playbackRate);
          }
        } catch {
          // ignore
        }

        // Apply seek for VODs only (never seek live streams except via Seek to Live)
        const localTime = safeGetTime();
        const drift = Math.abs(localTime - expected);
        const isLive = detectIsLive(player);

        if (!isLive && (options?.forceSeek || drift > 0.75)) {
          try {
            player.seekTo(expected, true);
          } catch {
            // ignore
          }
        }

        // Apply play/pause state
        try {
          const ytState = player.getPlayerState();
          if (state.isPlaying && ytState !== 1 && ytState !== 3) {
            player.playVideo();
          } else if (!state.isPlaying && ytState === 1) {
            player.pauseVideo();
          }
        } catch {
          // ignore
        }
      },
      [safeGetTime, suppressRemoteEcho],
    );

    const unlockAudio = useCallback(() => {
      joinedAudioRef.current = true;
      setJoinedAudio(true);
      const player = playerRef.current;
      const state = playbackRef.current;
      if (!player || !state.videoId) return;

      try {
        if (player.isMuted()) player.unMute();
      } catch {
        // ignore
      }

      const expected = computeExpectedTime(state, getServerNowRef.current());
      suppressRemoteEcho(1400);
      try {
        player.setPlaybackRate(state.playbackRate);
        const isLive = detectIsLive(player);
        if (!isLive) {
          player.seekTo(expected, true);
        } else {
          const dur = player.getDuration();
          if (Number.isFinite(dur) && dur > 0) {
            player.seekTo(dur, true);
          }
        }
        if (state.isPlaying) {
          player.playVideo();
        } else {
          player.pauseVideo();
        }
      } catch {
        // ignore
      }
    }, [suppressRemoteEcho]);

    // Auto-unlock audio if the room starts empty (no video loaded yet)
    useEffect(() => {
      if (playback.version > 0 && !playback.videoId && !joinedAudioRef.current) {
        joinedAudioRef.current = true;
        setJoinedAudio(true);
      }
    }, [playback.version, playback.videoId]);

    useImperativeHandle(
      ref,
      () => ({
        getCurrentTime: safeGetTime,
        resyncNow: () => {
          if (!joinedAudioRef.current) {
            unlockAudio();
            return;
          }
          applyPlaybackToPlayer(playbackRef.current, { forceSeek: true });
        },
        unlockAudio,
      }),
      [applyPlaybackToPlayer, safeGetTime, unlockAudio],
    );

    // Initialize YouTube player once
    useEffect(() => {
      let disposed = false;

      loadYouTubeIframeApi()
        .then((YT) => {
          if (disposed || !containerRef.current) return;

          // Create a fresh mount div inside containerRef so YT replaces only that inner div
          containerRef.current.innerHTML = "";
          const mountNode = document.createElement("div");
          mountNode.className = "w-full h-full";
          containerRef.current.appendChild(mountNode);

          const player = new YT.Player(mountNode, {
            width: "100%",
            height: "100%",
            playerVars: {
              autoplay: 0,
              controls: 1,
              rel: 0,
              modestbranding: 1,
              playsinline: 1,
              enablejsapi: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: () => {
                if (disposed) return;
                setPlayerReady(true);
                if (playbackRef.current.videoId) {
                  applyPlaybackToPlayer(playbackRef.current, { forceSeek: true });
                }
              },
              onStateChange: (event) => {
                if (disposed) return;
                const stateCode = event.data;

                // Cancel pending pause debounce on any non-pause state
                if (stateCode !== 2 && pauseDebounceRef.current) {
                  clearTimeout(pauseDebounceRef.current);
                  pauseDebounceRef.current = null;
                }

                // If user clicks play inside the YT iframe directly, mark audio unlocked
                if (stateCode === 1 && !joinedAudioRef.current) {
                  joinedAudioRef.current = true;
                  setJoinedAudio(true);
                  const current = playbackRef.current;
                  if (current.isPlaying) {
                    applyPlaybackToPlayer(current, { forceSeek: true });
                    return;
                  }
                }

                if (Date.now() < suppressUntilRef.current) return;
                if (!joinedAudioRef.current) return;

                const currentPlayback = playbackRef.current;
                if (!currentPlayback.videoId) return;

                const localTime = safeGetTime();
                const expected = computeExpectedTime(
                  currentPlayback,
                  getServerNowRef.current(),
                );
                const isLive = detectIsLive(event.target);

                if (stateCode === 1) {
                  // PLAYING
                  if (!currentPlayback.isPlaying) {
                    callbacksRef.current.onLocalPlay(localTime);
                  } else if (!isLive && Math.abs(localTime - expected) > 1.8) {
                    // User scrubbed the YouTube player timeline directly
                    callbacksRef.current.onLocalSeek(localTime);
                  }
                } else if (stateCode === 2) {
                  // PAUSED — debounce slightly because scrubbing fires PAUSED -> BUFFERING -> PLAYING
                  if (currentPlayback.isPlaying) {
                    pauseDebounceRef.current = setTimeout(() => {
                      pauseDebounceRef.current = null;
                      if (Date.now() < suppressUntilRef.current) return;
                      const p = playerRef.current;
                      if (p && p.getPlayerState() === 2 && playbackRef.current.isPlaying) {
                        callbacksRef.current.onLocalPause(safeGetTime());
                      }
                    }, 260);
                  }
                }
              },
              onPlaybackRateChange: (event) => {
                if (disposed) return;
                if (Date.now() < suppressUntilRef.current) return;
                if (!joinedAudioRef.current) return;
                const nextRate = event.data;
                if (Math.abs(nextRate - playbackRef.current.playbackRate) > 0.01) {
                  callbacksRef.current.onLocalRateChange(nextRate, safeGetTime());
                }
              },
              onError: (event) => {
                if (disposed) return;
                const code = event.data;
                if (code === 101 || code === 150) {
                  setYtError(
                    "The video owner disabled playback on external websites (embedding restricted).",
                  );
                } else if (code === 100) {
                  setYtError("This YouTube video was not found or is private.");
                } else {
                  setYtError(`YouTube player error (code ${code}). Try loading another link.`);
                }
              },
            },
          });

          playerRef.current = player;
        })
        .catch(() => {
          if (!disposed) {
            setYtError("Could not load the YouTube player API. Check your connection.");
          }
        });

      return () => {
        disposed = true;
        if (pauseDebounceRef.current) clearTimeout(pauseDebounceRef.current);
        try {
          playerRef.current?.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
        loadedVideoIdRef.current = null;
      };
    }, [applyPlaybackToPlayer, safeGetTime]);

    // Apply incoming server playback updates
    useEffect(() => {
      if (!playerReady || !playback.videoId) return;
      if (lastUpdate?.action === "meta") return;

      const isLiveJump = playback.liveSyncNonce > lastLiveNonceRef.current;
      lastLiveNonceRef.current = playback.liveSyncNonce;

      applyPlaybackToPlayer(playback, {
        forceSeek: lastUpdate?.action === "seek" || lastUpdate?.action === "load",
        isLiveJump,
      });
    }, [playerReady, playback, lastUpdate, applyPlaybackToPlayer]);

    // Periodic telemetry & gentle drift correction
    useEffect(() => {
      let tickCount = 0;

      const interval = setInterval(() => {
        tickCount++;
        const player = playerRef.current;
        const currentPlayback = playbackRef.current;

        if (!player || !playerReady || !currentPlayback.videoId) {
          callbacksRef.current.onTelemetry({
            currentTime: 0,
            duration: 0,
            isLive: false,
            availableRates: [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2],
            driftMs: 0,
            ready: playerReady,
            joinedAudio: joinedAudioRef.current,
          });
          return;
        }

        let currentTime = 0;
        let duration = 0;
        let isLive = false;
        let availableRates: number[] = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
        let ytState = -1;

        try {
          currentTime = player.getCurrentTime() || 0;
          duration = player.getDuration() || 0;
          ytState = player.getPlayerState();
          isLive = detectIsLive(player);
          const rates = player.getAvailablePlaybackRates?.();
          if (Array.isArray(rates) && rates.length > 0) {
            availableRates = rates;
          }
        } catch {
          return;
        }

        const expected = computeExpectedTime(
          currentPlayback,
          getServerNowRef.current(),
        );
        const driftSeconds = currentTime - expected;
        const driftMs = Math.round(driftSeconds * 1000);

        callbacksRef.current.onTelemetry({
          currentTime,
          duration,
          isLive,
          availableRates,
          driftMs,
          ready: true,
          joinedAudio: joinedAudioRef.current,
        });

        // Every 2.5s (5 ticks of 500ms), gently correct drift or mismatched rate
        if (
          tickCount % 5 === 0 &&
          joinedAudioRef.current &&
          currentPlayback.isPlaying &&
          ytState === 1 &&
          Date.now() > suppressUntilRef.current
        ) {
          try {
            const actualRate = player.getPlaybackRate();
            if (
              Math.abs(actualRate - currentPlayback.playbackRate) > 0.01 &&
              availableRates.includes(currentPlayback.playbackRate)
            ) {
              suppressRemoteEcho(600);
              player.setPlaybackRate(currentPlayback.playbackRate);
            }
          } catch {
            // ignore
          }

          if (!isLive && Math.abs(driftSeconds) > 1.35) {
            suppressRemoteEcho(1100);
            try {
              player.seekTo(expected, true);
            } catch {
              // ignore
            }
          }
        }
      }, 500);

      return () => clearInterval(interval);
    }, [playerReady, suppressRemoteEcho]);

    const showJoinOverlay = Boolean(playback.videoId && !joinedAudio);

    return (
      <div className="relative w-full aspect-video overflow-hidden rounded-2xl bg-zinc-900 ring-1 ring-white/10 shadow-2xl">
        {/* YouTube IFrame host */}
        <div
          ref={containerRef}
          className={`w-full h-full ${playback.videoId ? "opacity-100" : "opacity-0 pointer-events-none"}`}
        />

        {/* Empty room placeholder */}
        {!playback.videoId && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center bg-gradient-to-br from-zinc-900 via-zinc-950 to-zinc-900">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-400 ring-1 ring-rose-500/20">
              <Tv2 className="h-8 w-8" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h2 className="text-lg font-semibold text-zinc-100">
                No video loaded yet
              </h2>
              <p className="text-sm text-zinc-400">
                Paste any YouTube video, live stream, or Shorts link in the bar above
                to start watching together in sync.
              </p>
            </div>
          </div>
        )}

        {/* Click-to-Join & Sync overlay (satisfies browser autoplay policy) */}
        {showJoinOverlay && (
          <button
            type="button"
            onClick={unlockAudio}
            className="group absolute inset-0 z-10 flex flex-col items-center justify-center gap-4 bg-zinc-950/75 backdrop-blur-md transition hover:bg-zinc-950/65 cursor-pointer"
          >
            <div className="flex h-20 w-20 items-center justify-center rounded-full bg-rose-500 text-white shadow-lg shadow-rose-500/30 transition group-hover:scale-105 group-hover:bg-rose-400">
              <Play className="h-9 w-9 fill-current ml-1" />
            </div>
            <div className="max-w-lg px-6 text-center space-y-1.5">
              <p className="text-lg font-semibold text-white">
                Click to Join &amp; Sync Playback
              </p>
              {playback.videoTitle && (
                <p className="text-sm text-zinc-300 line-clamp-1">
                  {playback.videoTitle}
                </p>
              )}
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs text-zinc-300">
                <Volume2 className="h-3.5 w-3.5 text-rose-400" />
                <span>
                  {playback.isPlaying ? "Playing" : "Paused"} at {playback.playbackRate}x
                </span>
              </div>
            </div>
          </button>
        )}

        {/* Embed / YouTube error overlay */}
        {ytError && playback.videoId && (
          <div className="absolute inset-x-4 bottom-4 z-20 flex items-center gap-2.5 rounded-xl bg-rose-950/90 px-4 py-3 text-sm text-rose-100 ring-1 ring-rose-500/40 backdrop-blur">
            <Radio className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{ytError}</span>
          </div>
        )}
      </div>
    );
  },
);
