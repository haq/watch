import { existsSync } from "node:fs";
import path from "node:path";
import type { ServerWebSocket } from "bun";
import type { ClientMessage, ServerMessage } from "../shared/protocol";
import { sanitizeRoomId } from "../shared/youtube";
import { RoomManager } from "./rooms";

interface SocketData {
  roomId: string;
  participantId: string;
  joined: boolean;
}

const PORT = Number(process.env.PORT ?? 3000);
const CLIENT_DIST_DIR = path.resolve(process.cwd(), "dist/client");
const HAS_CLIENT_BUILD = existsSync(path.join(CLIENT_DIST_DIR, "index.html"));

const roomManager = new RoomManager();

function encode(msg: ServerMessage): string {
  return JSON.stringify(msg);
}

async function fetchYouTubeTitle(videoId: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const url = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&format=json`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as { title?: unknown };
    return typeof data.title === "string" && data.title.trim()
      ? data.title.trim()
      : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function broadcastToRoom(roomId: string, msg: ServerMessage): void {
  server.publish(`room:${roomId}`, encode(msg));
}

function sendToSocket(ws: ServerWebSocket<SocketData>, msg: ServerMessage): void {
  ws.send(encode(msg));
}

function tryParseClientMessage(raw: string | Buffer): ClientMessage | null {
  try {
    const text = typeof raw === "string" ? raw : raw.toString("utf8");
    const parsed = JSON.parse(text) as { type?: unknown };
    if (!parsed || typeof parsed !== "object" || typeof parsed.type !== "string") {
      return null;
    }
    return parsed as ClientMessage;
  } catch {
    return null;
  }
}

async function serveStatic(pathname: string): Promise<Response> {
  if (!HAS_CLIENT_BUILD) {
    return new Response(
      "watch server is running. Start the dev server (`mise run dev`) or build the client (`mise run build`).",
      { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }

  const normalized = pathname === "/" ? "/index.html" : pathname;
  const candidatePath = path.resolve(CLIENT_DIST_DIR, `.${normalized}`);

  if (candidatePath.startsWith(CLIENT_DIST_DIR)) {
    const file = Bun.file(candidatePath);
    if (await file.exists()) {
      const isHashedAsset = pathname.startsWith("/assets/");
      return new Response(file, {
        headers: {
          "cache-control": isHashedAsset
            ? "public, max-age=31536000, immutable"
            : "no-cache",
        },
      });
    }
  }

  return new Response(Bun.file(path.join(CLIENT_DIST_DIR, "index.html")), {
    headers: { "cache-control": "no-cache" },
  });
}

const server = Bun.serve<SocketData>({
  port: PORT,
  hostname: "0.0.0.0",
  async fetch(req, bunServer) {
    const url = new URL(req.url);

    if (req.method === "GET" && url.pathname === "/api/health") {
      return Response.json({
        ok: true,
        rooms: roomManager.roomCount,
        uptimeSeconds: Math.floor(process.uptime()),
      });
    }

    // List active rooms
    if (req.method === "GET" && url.pathname === "/api/rooms") {
      return Response.json({ rooms: roomManager.listRooms() });
    }

    // Create room
    if (req.method === "POST" && url.pathname === "/api/rooms") {
      let body: { roomId?: string } = {};
      try {
        const text = await req.text();
        if (text) body = JSON.parse(text) as typeof body;
      } catch {
        return Response.json({ error: "Invalid JSON body" }, { status: 400 });
      }

      let preferredId: string | undefined;
      if (body.roomId && body.roomId.trim()) {
        const sanitized = sanitizeRoomId(body.roomId);
        if (!sanitized) {
          return Response.json(
            { error: "Room name must be 2–32 letters, numbers, hyphens, or underscores." },
            { status: 400 },
          );
        }
        preferredId = sanitized;
      }

      const room = roomManager.createRoom(preferredId);
      return Response.json({ roomId: room.id }, { status: 201 });
    }

    // WebSocket upgrade
    if (url.pathname === "/ws") {
      const rawRoomId = url.searchParams.get("room") ?? "";
      const roomId = sanitizeRoomId(rawRoomId);
      if (!roomId) {
        return new Response("Invalid room ID", { status: 400 });
      }

      const upgraded = bunServer.upgrade(req, {
        data: {
          roomId,
          participantId: crypto.randomUUID(),
          joined: false,
        },
      });

      if (upgraded) return undefined;
      return new Response("WebSocket upgrade failed", { status: 426 });
    }

    if (req.method === "GET" || req.method === "HEAD") {
      return serveStatic(url.pathname);
    }

    return new Response("Not Found", { status: 404 });
  },

  websocket: {
    idleTimeout: 120,
    maxPayloadLength: 16 * 1024,

    open(ws) {
      ws.subscribe(`room:${ws.data.roomId}`);
    },

    message(ws, raw) {
      const msg = tryParseClientMessage(raw);
      if (!msg) {
        sendToSocket(ws, { type: "error", message: "Malformed message" });
        return;
      }

      const { roomId, participantId } = ws.data;

      if (msg.type === "ping") {
        sendToSocket(ws, {
          type: "pong",
          clientTime: typeof msg.clientTime === "number" ? msg.clientTime : Date.now(),
          serverTime: Date.now(),
        });
        return;
      }

      if (msg.type === "join") {
        const { room } = roomManager.joinRoom(roomId, participantId, msg.name);
        ws.data.joined = true;

        sendToSocket(ws, {
          type: "welcome",
          participantId,
          snapshot: roomManager.getSnapshot(room),
        });

        broadcastToRoom(roomId, {
          type: "participants:update",
          participants: Array.from(room.participants.values()),
        });
        return;
      }

      const room = roomManager.getRoom(roomId);
      const actor = room?.participants.get(participantId);
      if (!room || !actor) {
        sendToSocket(ws, { type: "error", message: "Join the room first" });
        return;
      }

      switch (msg.type) {
        case "rename": {
          const updated = roomManager.renameParticipant(roomId, participantId, msg.name);
          if (!updated) return;
          broadcastToRoom(roomId, {
            type: "participants:update",
            participants: Array.from(room.participants.values()),
          });
          break;
        }

        case "sync:request": {
          sendToSocket(ws, {
            type: "sync:state",
            playback: { ...room.playback },
            serverTime: Date.now(),
          });
          break;
        }

        case "video:load": {
          const playback = roomManager.loadVideo(roomId, msg.videoId, msg.startTime);
          if (!playback) {
            sendToSocket(ws, { type: "error", message: "Invalid YouTube video ID" });
            return;
          }

          broadcastToRoom(roomId, {
            type: "playback:update",
            playback,
            actorId: actor.id,
            actorName: actor.name,
            action: "load",
            serverTime: Date.now(),
          });

          void fetchYouTubeTitle(msg.videoId).then((title) => {
            if (!title) return;
            const updated = roomManager.setVideoTitle(roomId, msg.videoId, title);
            if (!updated) return;
            broadcastToRoom(roomId, {
              type: "playback:update",
              playback: updated,
              actorId: actor.id,
              actorName: actor.name,
              action: "meta",
              serverTime: Date.now(),
            });
          });
          break;
        }

        case "playback:play":
        case "playback:pause":
        case "playback:seek":
        case "playback:rate":
        case "playback:live": {
          const action = msg.type.replace("playback:", "") as
            | "play"
            | "pause"
            | "seek"
            | "rate"
            | "live";
          const payload =
            msg.type === "playback:rate"
              ? { rate: msg.rate, time: msg.time }
              : msg.type === "playback:live"
                ? {}
                : { time: msg.time };

          const playback = roomManager.updatePlayback(roomId, action, payload);
          if (!playback) return;

          broadcastToRoom(roomId, {
            type: "playback:update",
            playback,
            actorId: actor.id,
            actorName: actor.name,
            action,
            serverTime: Date.now(),
          });
          break;
        }
      }
    },

    close(ws) {
      const { roomId, participantId, joined } = ws.data;
      ws.unsubscribe(`room:${ws.data.roomId}`);
      if (!joined) return;

      const left = roomManager.leaveRoom(roomId, participantId);
      if (!left) return;

      broadcastToRoom(roomId, {
        type: "participants:update",
        participants: Array.from(left.room.participants.values()),
      });
    },
  },
});

console.log(
  `[watch] Server listening on http://0.0.0.0:${server.port} (${HAS_CLIENT_BUILD ? "static build" : "dev mode"})`,
);
