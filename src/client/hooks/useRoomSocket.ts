import { useCallback, useEffect, useRef, useState } from "react";
import type {
  ClientMessage,
  Participant,
  PlaybackAction,
  PlaybackState,
  ServerMessage,
} from "../../shared/protocol";

export type ConnectionStatus = "connecting" | "connected" | "reconnecting" | "error";

export interface PlaybackUpdateEvent {
  playback: PlaybackState;
  actorId: string;
  actorName: string;
  action: PlaybackAction;
  receivedAt: number;
}

interface PingSample {
  rtt: number;
  offset: number;
}

const DEFAULT_PLAYBACK: PlaybackState = {
  videoId: null,
  videoTitle: null,
  isPlaying: false,
  playbackRate: 1,
  baseTime: 0,
  updatedAt: Date.now(),
  version: 0,
  liveSyncNonce: 0,
};

export function useRoomSocket(roomId: string, displayName: string) {
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [playback, setPlayback] = useState<PlaybackState>(DEFAULT_PLAYBACK);
  const [lastUpdate, setLastUpdate] = useState<PlaybackUpdateEvent | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const nameRef = useRef(displayName);
  nameRef.current = displayName;

  const clockOffsetRef = useRef(0);
  const pingSamplesRef = useRef<PingSample[]>([]);

  const getServerNow = useCallback(() => {
    return Date.now() + clockOffsetRef.current;
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    let closedByUser = false;
    let reconnectAttempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingInterval: ReturnType<typeof setInterval> | null = null;
    let burstTimers: ReturnType<typeof setTimeout>[] = [];

    const recordClockSample = (clientTime: number, serverTime: number) => {
      const now = Date.now();
      const rtt = Math.max(0, now - clientTime);
      const offset = serverTime + rtt / 2 - now;

      const samples = pingSamplesRef.current;
      samples.push({ rtt, offset });
      if (samples.length > 6) samples.shift();

      let best = samples[0]!;
      for (const s of samples) {
        if (s.rtt < best.rtt) best = s;
      }
      clockOffsetRef.current = best.offset;
      setLatencyMs(Math.round(rtt));
    };

    const sendPing = (ws: WebSocket) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "ping", clientTime: Date.now() }));
      }
    };

    const connect = () => {
      if (closedByUser) return;

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${protocol}//${window.location.host}/ws?room=${encodeURIComponent(roomId)}`;

      setStatus(reconnectAttempt === 0 ? "connecting" : "reconnecting");
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.addEventListener("open", () => {
        reconnectAttempt = 0;
        setErrorMessage(null);
        setStatus("connected");

        ws.send(JSON.stringify({ type: "join", name: nameRef.current }));

        sendPing(ws);
        burstTimers = [
          setTimeout(() => sendPing(ws), 250),
          setTimeout(() => sendPing(ws), 600),
        ];
        pingInterval = setInterval(() => sendPing(ws), 25_000);
      });

      ws.addEventListener("message", (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case "pong": {
            recordClockSample(msg.clientTime, msg.serverTime);
            break;
          }
          case "welcome": {
            setParticipantId(msg.participantId);
            setPlayback(msg.snapshot.playback);
            setParticipants(msg.snapshot.participants);
            if (pingSamplesRef.current.length === 0) {
              clockOffsetRef.current = msg.snapshot.serverTime - Date.now();
            }
            setLastUpdate({
              playback: msg.snapshot.playback,
              actorId: "system",
              actorName: "Room",
              action: "load",
              receivedAt: Date.now(),
            });
            break;
          }
          case "playback:update": {
            setPlayback(msg.playback);
            setLastUpdate({
              playback: msg.playback,
              actorId: msg.actorId,
              actorName: msg.actorName,
              action: msg.action,
              receivedAt: Date.now(),
            });
            break;
          }
          case "sync:state": {
            setPlayback(msg.playback);
            setLastUpdate({
              playback: msg.playback,
              actorId: "system",
              actorName: "Sync",
              action: "seek",
              receivedAt: Date.now(),
            });
            break;
          }
          case "participants:update": {
            setParticipants(msg.participants);
            break;
          }
          case "error": {
            setErrorMessage(msg.message);
            break;
          }
        }
      });

      ws.addEventListener("close", () => {
        if (pingInterval) clearInterval(pingInterval);
        for (const t of burstTimers) clearTimeout(t);
        burstTimers = [];

        if (closedByUser) return;
        setStatus("reconnecting");
        const delay = Math.min(5000, 500 * 2 ** reconnectAttempt);
        reconnectAttempt++;
        reconnectTimer = setTimeout(connect, delay);
      });

      ws.addEventListener("error", () => {
        ws.close();
      });
    };

    connect();

    return () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (pingInterval) clearInterval(pingInterval);
      for (const t of burstTimers) clearTimeout(t);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [roomId]);

  const loadVideo = useCallback(
    (videoId: string, startTime?: number) => {
      send({ type: "video:load", videoId, startTime });
    },
    [send],
  );

  const play = useCallback(
    (time: number) => {
      send({ type: "playback:play", time });
    },
    [send],
  );

  const pause = useCallback(
    (time: number) => {
      send({ type: "playback:pause", time });
    },
    [send],
  );

  const seek = useCallback(
    (time: number) => {
      send({ type: "playback:seek", time });
    },
    [send],
  );

  const setRate = useCallback(
    (rate: number, time: number) => {
      send({ type: "playback:rate", rate, time });
    },
    [send],
  );

  const jumpToLive = useCallback(() => {
    send({ type: "playback:live" });
  }, [send]);

  const rename = useCallback(
    (name: string) => {
      send({ type: "rename", name });
    },
    [send],
  );

  const requestSync = useCallback(() => {
    send({ type: "sync:request" });
  }, [send]);

  return {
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
  };
}
