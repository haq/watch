import { type FormEvent, useCallback, useEffect, useState } from "react";
import { ArrowRight, Play, Plus, RefreshCw, Users } from "lucide-react";
import type { RoomSummary } from "../../shared/protocol";

interface HomePageProps {
  onEnterRoom: (roomId: string) => void;
}

export function HomePage({ onEnterRoom }: HomePageProps) {
  const [roomName, setRoomName] = useState("");
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchRooms = useCallback(async () => {
    try {
      const res = await fetch("/api/rooms");
      if (!res.ok) return;
      const data = (await res.json()) as { rooms?: RoomSummary[] };
      setRooms(data.rooms ?? []);
    } catch {
      // ignore transient network errors
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    void fetchRooms();
    const timer = setInterval(() => void fetchRooms(), 5000);
    return () => clearInterval(timer);
  }, [fetchRooms]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          roomId: roomName.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { roomId?: string; error?: string };
      if (!res.ok || !data.roomId) {
        setError(data.error ?? "Could not create room.");
        return;
      }
      onEnterRoom(data.roomId);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex items-center justify-center px-4 py-12">
      <main className="w-full max-w-lg space-y-8">
        {/* Minimal Brand */}
        <header className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500 text-white">
            <Play className="h-4 w-4 fill-current ml-0.5" />
          </span>
          <h1 className="text-xl font-semibold tracking-tight text-white">Watch</h1>
        </header>

        {/* Create Room */}
        <form onSubmit={handleCreate} className="space-y-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              maxLength={32}
              value={roomName}
              onChange={(e) => {
                setRoomName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Room name (optional)"
              className="flex-1 rounded-xl bg-zinc-900 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 ring-1 ring-white/10 focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-rose-400 disabled:opacity-50 cursor-pointer shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>{creating ? "Creating…" : "New room"}</span>
            </button>
          </div>
          {error && <p className="text-xs text-rose-400 px-1">{error}</p>}
        </form>

        {/* Active Rooms */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-medium uppercase tracking-wider text-zinc-500">
              Active rooms
            </h2>
            <button
              type="button"
              onClick={() => void fetchRooms()}
              className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300 transition cursor-pointer"
              title="Refresh active rooms"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Refresh</span>
            </button>
          </div>

          {loadingRooms ? (
            <div className="rounded-xl bg-zinc-900/50 px-4 py-8 text-center text-sm text-zinc-500 ring-1 ring-white/5">
              Loading rooms…
            </div>
          ) : rooms.length === 0 ? (
            <div className="rounded-xl bg-zinc-900/50 px-4 py-8 text-center text-sm text-zinc-500 ring-1 ring-white/5">
              No active rooms right now.
            </div>
          ) : (
            <ul className="divide-y divide-white/5 overflow-hidden rounded-xl bg-zinc-900/70 ring-1 ring-white/10">
              {rooms.map((room) => (
                <li key={room.roomId}>
                  <button
                    type="button"
                    onClick={() => onEnterRoom(room.roomId)}
                    className="group w-full px-4 py-3.5 flex items-center justify-between gap-4 text-left transition hover:bg-zinc-800/70 cursor-pointer"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-medium text-white">
                          #{room.roomId}
                        </span>
                        {room.isPlaying && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        )}
                        {room.playbackRate !== 1 && (
                          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] font-mono text-zinc-400">
                            {room.playbackRate}x
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-zinc-400">
                        {room.videoTitle ??
                          (room.videoId ? `YouTube (${room.videoId})` : "No video loaded")}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 text-xs text-zinc-400">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Users className="h-3.5 w-3.5 text-zinc-500" />
                        {room.participantCount}
                      </span>
                      <ArrowRight className="h-4 w-4 text-zinc-600 transition group-hover:translate-x-0.5 group-hover:text-zinc-200" />
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
