import { afterEach, describe, expect, test } from "bun:test";
import { RoomManager } from "./rooms";

describe("RoomManager", () => {
  let manager: RoomManager;

  afterEach(() => {
    manager?.stop();
  });

  test("manages room lifecycle, speed changes, live sync, and active room listing", () => {
    manager = new RoomManager();
    const room = manager.createRoom("movie-night");
    expect(room.id).toBe("movie-night");

    // Empty room with no video is not listed yet
    expect(manager.listRooms()).toHaveLength(0);

    const joined = manager.joinRoom("movie-night", "user-1", "Affan");
    expect(joined.participant.name).toBe("Affan");
    expect(room.participants.size).toBe(1);
    expect(manager.listRooms()).toHaveLength(1);

    const loaded = manager.loadVideo("movie-night", "dQw4w9WgXcQ", 12);
    expect(loaded?.videoId).toBe("dQw4w9WgXcQ");
    expect(loaded?.baseTime).toBe(12);
    expect(loaded?.isPlaying).toBe(true);
    expect(loaded?.playbackRate).toBe(1);

    const sped = manager.updatePlayback("movie-night", "rate", {
      rate: 1.5,
      time: 42,
    });
    expect(sped?.playbackRate).toBe(1.5);
    expect(sped?.baseTime).toBe(42);

    const listed = manager.listRooms();
    expect(listed[0]).toMatchObject({
      roomId: "movie-night",
      participantCount: 1,
      videoId: "dQw4w9WgXcQ",
      playbackRate: 1.5,
    });

    const live = manager.updatePlayback("movie-night", "live");
    expect(live?.playbackRate).toBe(1);
    expect(live?.liveSyncNonce).toBe(1);

    const left = manager.leaveRoom("movie-night", "user-1");
    expect(left?.room.participants.size).toBe(0);
  });
});
