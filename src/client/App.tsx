import { useCallback, useEffect, useState } from "react";
import { sanitizeRoomId } from "../shared/youtube";
import { HomePage } from "./components/HomePage";
import { RoomPage } from "./components/RoomPage";

const NAME_STORAGE_KEY = "watch:display-name";

function getRoomIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/r\/([^/]+)\/?$/);
  if (!match?.[1]) return null;
  return sanitizeRoomId(decodeURIComponent(match[1]));
}

function getInitialDisplayName(): string {
  try {
    const saved = localStorage.getItem(NAME_STORAGE_KEY)?.trim();
    if (saved) return saved;
  } catch {
    // ignore storage errors
  }
  const suffix = Math.floor(100 + Math.random() * 900);
  return `Viewer ${suffix}`;
}

export function App() {
  const [roomId, setRoomId] = useState<string | null>(() =>
    getRoomIdFromPath(window.location.pathname),
  );
  const [displayName, setDisplayName] = useState<string>(getInitialDisplayName);

  useEffect(() => {
    const onPopState = () => {
      setRoomId(getRoomIdFromPath(window.location.pathname));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const handleDisplayNameChange = useCallback((nextName: string) => {
    setDisplayName(nextName);
    try {
      localStorage.setItem(NAME_STORAGE_KEY, nextName);
    } catch {
      // ignore
    }
  }, []);

  const handleEnterRoom = useCallback((nextRoomId: string) => {
    const clean = sanitizeRoomId(nextRoomId);
    if (!clean) return;
    window.history.pushState({}, "", `/r/${encodeURIComponent(clean)}`);
    setRoomId(clean);
  }, []);

  const handleLeaveRoom = useCallback(() => {
    window.history.pushState({}, "", "/");
    setRoomId(null);
  }, []);

  if (roomId) {
    return (
      <RoomPage
        key={roomId}
        roomId={roomId}
        displayName={displayName}
        onDisplayNameChange={handleDisplayNameChange}
        onLeave={handleLeaveRoom}
      />
    );
  }

  return <HomePage onEnterRoom={handleEnterRoom} />;
}
