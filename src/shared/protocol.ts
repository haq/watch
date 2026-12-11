export const PLAYBACK_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export interface Participant {
  id: string;
  name: string;
  color: string;
  joinedAt: number;
}

export interface PlaybackState {
  videoId: string | null;
  videoTitle: string | null;
  isPlaying: boolean;
  playbackRate: number;
  baseTime: number;
  updatedAt: number;
  version: number;
  liveSyncNonce: number;
}

export interface RoomSummary {
  roomId: string;
  participantCount: number;
  videoId: string | null;
  videoTitle: string | null;
  isPlaying: boolean;
  playbackRate: number;
}

export interface RoomSnapshot {
  roomId: string;
  playback: PlaybackState;
  participants: Participant[];
  serverTime: number;
}

export type PlaybackAction =
  | "load"
  | "play"
  | "pause"
  | "seek"
  | "rate"
  | "live"
  | "meta";

export type ClientMessage =
  | { type: "join"; name: string }
  | { type: "rename"; name: string }
  | { type: "ping"; clientTime: number }
  | { type: "video:load"; videoId: string; startTime?: number }
  | { type: "playback:play"; time: number }
  | { type: "playback:pause"; time: number }
  | { type: "playback:seek"; time: number }
  | { type: "playback:rate"; rate: number; time: number }
  | { type: "playback:live" }
  | { type: "sync:request" };

export type ServerMessage =
  | { type: "welcome"; participantId: string; snapshot: RoomSnapshot }
  | { type: "pong"; clientTime: number; serverTime: number }
  | {
      type: "playback:update";
      playback: PlaybackState;
      actorId: string;
      actorName: string;
      action: PlaybackAction;
      serverTime: number;
    }
  | { type: "participants:update"; participants: Participant[] }
  | { type: "sync:state"; playback: PlaybackState; serverTime: number }
  | { type: "error"; message: string };
