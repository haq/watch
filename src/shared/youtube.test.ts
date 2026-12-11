import { describe, expect, test } from "bun:test";
import type { PlaybackState } from "./protocol";
import {
  clampPlaybackRate,
  computeExpectedTime,
  extractRoomIdFromInput,
  formatTime,
  parseYouTubeInput,
} from "./youtube";

describe("parseYouTubeInput", () => {
  test("parses standard watch URL with timestamp", () => {
    expect(
      parseYouTubeInput("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s"),
    ).toEqual({ videoId: "dQw4w9WgXcQ", startTime: 90 });
  });

  test("parses short youtu.be URL", () => {
    expect(parseYouTubeInput("https://youtu.be/jfKfPfyJRdk?t=45")).toEqual({
      videoId: "jfKfPfyJRdk",
      startTime: 45,
    });
  });

  test("parses live stream URL", () => {
    expect(
      parseYouTubeInput("https://www.youtube.com/live/jfKfPfyJRdk?feature=share"),
    ).toEqual({ videoId: "jfKfPfyJRdk" });
  });

  test("parses Shorts URL and raw 11-char ID", () => {
    expect(
      parseYouTubeInput("https://youtube.com/shorts/abcdefghijk"),
    ).toEqual({ videoId: "abcdefghijk" });
    expect(parseYouTubeInput("dQw4w9WgXcQ")).toEqual({ videoId: "dQw4w9WgXcQ" });
  });

  test("rejects invalid inputs", () => {
    expect(parseYouTubeInput("https://example.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(parseYouTubeInput("not-valid")).toBeNull();
    expect(parseYouTubeInput("https://vimeo.com/123456789")).toBeNull();
  });
});

describe("computeExpectedTime", () => {
  const baseState: PlaybackState = {
    videoId: "dQw4w9WgXcQ",
    videoTitle: "Test",
    isPlaying: true,
    playbackRate: 1.5,
    baseTime: 100,
    updatedAt: 10_000,
    version: 1,
    liveSyncNonce: 0,
  };

  test("advances according to playbackRate while playing", () => {
    // 10 seconds elapsed at 1.5x => +15 seconds
    expect(computeExpectedTime(baseState, 20_000)).toBe(115);
  });

  test("freezes at baseTime while paused", () => {
    expect(
      computeExpectedTime({ ...baseState, isPlaying: false }, 99_000),
    ).toBe(100);
  });
});

describe("helpers", () => {
  test("extracts room IDs from invite links or raw codes", () => {
    expect(extractRoomIdFromInput("https://watch.example.com/r/Movie-Night")).toBe(
      "movie-night",
    );
    expect(extractRoomIdFromInput("k7m2px")).toBe("k7m2px");
    expect(extractRoomIdFromInput("bad room!")).toBeNull();
  });

  test("clamps playback rate and formats time", () => {
    expect(clampPlaybackRate(5)).toBe(2);
    expect(clampPlaybackRate(0.1)).toBe(0.25);
    expect(clampPlaybackRate(1.25)).toBe(1.25);
    expect(formatTime(65)).toBe("1:05");
    expect(formatTime(3661)).toBe("1:01:01");
  });
});
