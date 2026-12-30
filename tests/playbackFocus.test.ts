import { describe, expect, it } from "vitest";
import { nextPlayingKey } from "../src/lib/playbackFocus";

describe("nextPlayingKey (playback focus, Issue #24)", () => {
  it("claims focus when a card starts playing", () => {
    expect(nextPlayingKey(null, "a", true)).toBe("a");
  });

  it("last started card wins when another starts", () => {
    expect(nextPlayingKey("a", "b", true)).toBe("b");
  });

  it("clears focus when the playing card pauses/ends", () => {
    expect(nextPlayingKey("a", "a", false)).toBeNull();
  });

  it("a stale pause from a previous card does not clear the new claim", () => {
    expect(nextPlayingKey("b", "a", false)).toBe("b");
  });

  it("a pause report with no active focus is a no-op", () => {
    expect(nextPlayingKey(null, "a", false)).toBeNull();
  });
});
