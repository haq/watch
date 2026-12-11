import type { PlaybackState } from "./protocol";

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const ROOM_ID_REGEX = /^[a-zA-Z0-9_-]{2,32}$/;

export interface ParsedYouTubeInput {
  videoId: string;
  startTime?: number;
}

function parseTimestampParam(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isFinite(secs) && secs >= 0 ? secs : undefined;
  }
  const match = trimmed.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i);
  if (!match) return undefined;
  const hours = Number(match[1] ?? 0);
  const mins = Number(match[2] ?? 0);
  const secs = Number(match[3] ?? 0);
  const total = hours * 3600 + mins * 60 + secs;
  return total > 0 ? total : undefined;
}

export function parseYouTubeInput(input: string): ParsedYouTubeInput | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (VIDEO_ID_REGEX.test(trimmed)) {
    return { videoId: trimmed };
  }

  let url: URL;
  try {
    url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const startTime = parseTimestampParam(
    url.searchParams.get("t") ?? url.searchParams.get("start"),
  );

  let candidate: string | null = null;

  if (host === "youtu.be") {
    candidate = url.pathname.split("/").filter(Boolean)[0] ?? null;
  } else if (
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com" ||
    host === "youtube-nocookie.com"
  ) {
    if (url.pathname === "/watch") {
      candidate = url.searchParams.get("v");
    } else {
      const segments = url.pathname.split("/").filter(Boolean);
      const prefix = segments[0];
      if (
        prefix === "live" ||
        prefix === "shorts" ||
        prefix === "embed" ||
        prefix === "v"
      ) {
        candidate = segments[1] ?? null;
      }
    }
  }

  if (candidate && VIDEO_ID_REGEX.test(candidate)) {
    return startTime !== undefined ? { videoId: candidate, startTime } : { videoId: candidate };
  }

  return null;
}

export function isValidVideoId(id: string): boolean {
  return VIDEO_ID_REGEX.test(id);
}

export function sanitizeRoomId(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!ROOM_ID_REGEX.test(trimmed)) return null;
  return trimmed;
}

export function extractRoomIdFromInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (trimmed.includes("/r/")) {
    const after = trimmed.split("/r/")[1]?.split(/[?#/\s]/)[0] ?? "";
    return sanitizeRoomId(after);
  }

  return sanitizeRoomId(trimmed);
}

export function computeExpectedTime(
  playback: PlaybackState,
  serverNowMs: number,
): number {
  if (!playback.isPlaying) {
    return Math.max(0, playback.baseTime);
  }
  const elapsedSeconds = Math.max(0, (serverNowMs - playback.updatedAt) / 1000);
  return Math.max(0, playback.baseTime + elapsedSeconds * playback.playbackRate);
}

export function clampPlaybackRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  const clamped = Math.min(2, Math.max(0.25, rate));
  // Round to nearest 0.05 to keep rates tidy
  return Math.round(clamped * 20) / 20;
}

export function formatTime(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return "0:00";
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
