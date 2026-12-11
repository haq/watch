import type {
  Participant,
  PlaybackAction,
  PlaybackState,
  RoomSnapshot,
  RoomSummary,
} from "../shared/protocol";
import {
  clampPlaybackRate,
  computeExpectedTime,
  isValidVideoId,
} from "../shared/youtube";

const ROOM_CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const EMPTY_ROOM_TTL_MS = 10 * 60 * 1000;

const PARTICIPANT_COLORS = [
  "#fb7185",
  "#38bdf8",
  "#34d399",
  "#fbbf24",
  "#a78bfa",
  "#f472b6",
  "#2dd4bf",
  "#fb923c",
];

export interface Room {
  id: string;
  playback: PlaybackState;
  participants: Map<string, Participant>;
  createdAt: number;
  lastActiveAt: number;
  colorIndex: number;
}

function generateRoomCode(length = 6): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += ROOM_CODE_ALPHABET[bytes[i]! % ROOM_CODE_ALPHABET.length];
  }
  return out;
}

function sanitizeDisplayName(name: string): string {
  const cleaned = name.replace(/\s+/g, " ").trim().slice(0, 28);
  return cleaned || "Guest";
}

function sanitizeTime(time: number): number {
  if (!Number.isFinite(time) || time < 0) return 0;
  return Math.min(time, 48 * 3600);
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private cleanupTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.cleanupTimer = setInterval(() => this.pruneEmptyRooms(), 60_000);
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  stop(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  createRoom(preferredId?: string): Room {
    if (preferredId && this.rooms.has(preferredId)) {
      const existing = this.rooms.get(preferredId)!;
      existing.lastActiveAt = Date.now();
      return existing;
    }

    let id = preferredId ?? generateRoomCode();
    while (!preferredId && this.rooms.has(id)) {
      id = generateRoomCode();
    }

    const now = Date.now();
    const room: Room = {
      id,
      playback: {
        videoId: null,
        videoTitle: null,
        isPlaying: false,
        playbackRate: 1,
        baseTime: 0,
        updatedAt: now,
        version: 1,
        liveSyncNonce: 0,
      },
      participants: new Map(),
      createdAt: now,
      lastActiveAt: now,
      colorIndex: 0,
    };

    this.rooms.set(id, room);
    return room;
  }

  getRoom(roomId: string): Room | undefined {
    return this.rooms.get(roomId);
  }

  getOrCreateRoom(roomId: string): Room {
    return this.rooms.get(roomId) ?? this.createRoom(roomId);
  }

  listRooms(): RoomSummary[] {
    this.pruneEmptyRooms();
    return Array.from(this.rooms.values())
      .filter((r) => r.participants.size > 0 || r.playback.videoId !== null)
      .sort((a, b) => {
        if (b.participants.size !== a.participants.size) {
          return b.participants.size - a.participants.size;
        }
        return b.lastActiveAt - a.lastActiveAt;
      })
      .map((r) => ({
        roomId: r.id,
        participantCount: r.participants.size,
        videoId: r.playback.videoId,
        videoTitle: r.playback.videoTitle,
        isPlaying: r.playback.isPlaying,
        playbackRate: r.playback.playbackRate,
      }));
  }

  joinRoom(
    roomId: string,
    participantId: string,
    rawName: string,
  ): { room: Room; participant: Participant } {
    const room = this.getOrCreateRoom(roomId);
    const now = Date.now();
    room.lastActiveAt = now;

    const existing = room.participants.get(participantId);
    if (existing) {
      existing.name = sanitizeDisplayName(rawName);
      return { room, participant: existing };
    }

    const color =
      PARTICIPANT_COLORS[room.colorIndex % PARTICIPANT_COLORS.length]!;
    room.colorIndex++;

    const participant: Participant = {
      id: participantId,
      name: sanitizeDisplayName(rawName),
      color,
      joinedAt: now,
    };

    room.participants.set(participantId, participant);
    return { room, participant };
  }

  renameParticipant(
    roomId: string,
    participantId: string,
    rawName: string,
  ): Participant | null {
    const room = this.rooms.get(roomId);
    const participant = room?.participants.get(participantId);
    if (!room || !participant) return null;

    participant.name = sanitizeDisplayName(rawName);
    room.lastActiveAt = Date.now();
    return participant;
  }

  leaveRoom(
    roomId: string,
    participantId: string,
  ): { room: Room; participant: Participant } | null {
    const room = this.rooms.get(roomId);
    if (!room) return null;

    const participant = room.participants.get(participantId);
    if (!participant) return null;

    room.participants.delete(participantId);
    room.lastActiveAt = Date.now();
    return { room, participant };
  }

  loadVideo(
    roomId: string,
    videoId: string,
    startTime = 0,
  ): PlaybackState | null {
    const room = this.rooms.get(roomId);
    if (!room || !isValidVideoId(videoId)) return null;

    const now = Date.now();
    room.lastActiveAt = now;
    room.playback = {
      videoId,
      videoTitle: null,
      isPlaying: true,
      playbackRate: 1,
      baseTime: sanitizeTime(startTime),
      updatedAt: now,
      version: room.playback.version + 1,
      liveSyncNonce: room.playback.liveSyncNonce,
    };

    return { ...room.playback };
  }

  setVideoTitle(
    roomId: string,
    videoId: string,
    title: string,
  ): PlaybackState | null {
    const room = this.rooms.get(roomId);
    if (!room || room.playback.videoId !== videoId) return null;
    if (room.playback.videoTitle === title) return null;

    const now = Date.now();
    const currentExpected = computeExpectedTime(room.playback, now);
    room.playback = {
      ...room.playback,
      videoTitle: title.slice(0, 140),
      baseTime: currentExpected,
      updatedAt: now,
      version: room.playback.version + 1,
    };
    return { ...room.playback };
  }

  updatePlayback(
    roomId: string,
    action: Exclude<PlaybackAction, "load" | "meta">,
    payload: { time?: number; rate?: number } = {},
  ): PlaybackState | null {
    const room = this.rooms.get(roomId);
    if (!room || !room.playback.videoId) return null;

    const now = Date.now();
    room.lastActiveAt = now;
    const expected = computeExpectedTime(room.playback, now);
    const nextTime =
      payload.time !== undefined ? sanitizeTime(payload.time) : expected;

    switch (action) {
      case "play": {
        room.playback = {
          ...room.playback,
          isPlaying: true,
          baseTime: nextTime,
          updatedAt: now,
          version: room.playback.version + 1,
        };
        break;
      }
      case "pause": {
        room.playback = {
          ...room.playback,
          isPlaying: false,
          baseTime: nextTime,
          updatedAt: now,
          version: room.playback.version + 1,
        };
        break;
      }
      case "seek": {
        room.playback = {
          ...room.playback,
          baseTime: nextTime,
          updatedAt: now,
          version: room.playback.version + 1,
        };
        break;
      }
      case "rate": {
        const nextRate = clampPlaybackRate(payload.rate ?? 1);
        room.playback = {
          ...room.playback,
          playbackRate: nextRate,
          baseTime: nextTime,
          updatedAt: now,
          version: room.playback.version + 1,
        };
        break;
      }
      case "live": {
        room.playback = {
          ...room.playback,
          isPlaying: true,
          playbackRate: 1,
          updatedAt: now,
          version: room.playback.version + 1,
          liveSyncNonce: room.playback.liveSyncNonce + 1,
        };
        break;
      }
    }

    return { ...room.playback };
  }

  getSnapshot(room: Room): RoomSnapshot {
    return {
      roomId: room.id,
      playback: { ...room.playback },
      participants: Array.from(room.participants.values()),
      serverTime: Date.now(),
    };
  }

  private pruneEmptyRooms(): void {
    const cutoff = Date.now() - EMPTY_ROOM_TTL_MS;
    for (const [id, room] of this.rooms) {
      if (room.participants.size === 0 && room.lastActiveAt < cutoff) {
        this.rooms.delete(id);
      }
    }
  }
}
