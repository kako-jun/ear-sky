import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { usePostPayload } from "../src/hooks/usePostPayload";
import type { CueInput } from "../src/components/post-editor/types";
import type { Post } from "../src/types";

type PayloadParams = Parameters<typeof usePostPayload>[0];
type PayloadResult = ReturnType<typeof usePostPayload>;

const baseCues: CueInput[] = [
  {
    id: "cue-1",
    startSec: 42,
    endSec: 47,
    text: "Never gonna give you soup",
    originalText: "Never gonna give you up",
  },
];

const baseSubtitleCues: Post["cues"] = [
  {
    text: "Never gonna give you soup",
    originalText: "Never gonna give you up",
    showAt: 42,
    duration: 5,
  },
];

function baseParams(overrides: Partial<PayloadParams> = {}): PayloadParams {
  return {
    url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    parsed: { platform: "youtube", videoId: "dQw4w9WgXcQ" },
    cues: baseCues,
    subtitleCues: baseSubtitleCues,
    artistName: "Rick Astley",
    songTitle: "Never Gonna Give You Up",
    sourceLang: "en",
    targetLang: "ja",
    nickname: "tester",
    deleteKey: "secret",
    era: "",
    comment: "",
    tags: [],
    ...overrides,
  };
}

// usePostPayload is a hook but only relies on useMemo/useCallback, so its
// return value can be captured with a server render and no DOM environment.
function capturePayload(params: PayloadParams): PayloadResult {
  let captured: PayloadResult | null = null;
  function Harness() {
    captured = usePostPayload(params);
    return null;
  }
  renderToString(createElement(Harness));
  if (!captured) throw new Error("usePostPayload did not run during render");
  return captured;
}

describe("usePostPayload artistName / songTitle (#10)", () => {
  it("A1: trims surrounding whitespace in both previewPost and buildData", () => {
    const result = capturePayload(
      baseParams({ artistName: "  Rick Astley  ", songTitle: "  Never Gonna Give You Up  " }),
    );

    expect(result.previewPost.artistName).toBe("Rick Astley");
    expect(result.previewPost.songTitle).toBe("Never Gonna Give You Up");
    const data = result.buildData();
    expect(data?.artistName).toBe("Rick Astley");
    expect(data?.songTitle).toBe("Never Gonna Give You Up");
  });

  it("A2: keeps empty artistName and songTitle as empty strings, not '-', in both outputs", () => {
    const result = capturePayload(baseParams({ artistName: "", songTitle: "" }));

    expect(result.previewPost.artistName).toBe("");
    expect(result.previewPost.songTitle).toBe("");
    const data = result.buildData();
    expect(data?.artistName).toBe("");
    expect(data?.songTitle).toBe("");
  });

  it("A3: turns whitespace-only artistName and songTitle into empty strings in both outputs", () => {
    const result = capturePayload(baseParams({ artistName: "   ", songTitle: "   " }));

    expect(result.previewPost.artistName).toBe("");
    expect(result.previewPost.songTitle).toBe("");
    const data = result.buildData();
    expect(data?.artistName).toBe("");
    expect(data?.songTitle).toBe("");
  });

  it("A4: preserves a literal '-' entered by the user in both outputs", () => {
    const result = capturePayload(baseParams({ artistName: "-", songTitle: "-" }));

    expect(result.previewPost.artistName).toBe("-");
    expect(result.previewPost.songTitle).toBe("-");
    const data = result.buildData();
    expect(data?.artistName).toBe("-");
    expect(data?.songTitle).toBe("-");
  });

  it("A5: does not clear the non-empty side when only one of artistName / songTitle is empty", () => {
    const result = capturePayload(baseParams({ artistName: "", songTitle: "Never Gonna Give You Up" }));

    expect(result.previewPost.artistName).toBe("");
    expect(result.previewPost.songTitle).toBe("Never Gonna Give You Up");
    const data = result.buildData();
    expect(data?.artistName).toBe("");
    expect(data?.songTitle).toBe("Never Gonna Give You Up");
  });

  it("A6: buildData returns null when parsed is null while previewPost is still generated", () => {
    const result = capturePayload(baseParams({ parsed: null }));

    expect(result.buildData()).toBeNull();
    expect(result.previewPost.id).toBe("preview");
    expect(result.previewPost.artistName).toBe("Rick Astley");
    expect(result.previewPost.songTitle).toBe("Never Gonna Give You Up");
  });

  it("A9: platform 'other' cannot be submitted and buildData returns null (#19)", () => {
    const result = capturePayload(baseParams({
      url: "https://example.com/video",
      parsed: { platform: "other", videoId: "https://example.com/video" },
    }));

    expect(result.canSubmit).toBe(false);
    expect(result.buildData()).toBeNull();
  });

  it("A10: niconico and soundcloud posts stay submittable (#19)", () => {
    const nico = capturePayload(baseParams({
      url: "https://www.nicovideo.jp/watch/sm7726181",
      parsed: { platform: "niconico", videoId: "sm7726181" },
    }));
    expect(nico.canSubmit).toBe(true);
    expect(nico.buildData()?.platform).toBe("niconico");

    const sc = capturePayload(baseParams({
      url: "https://soundcloud.com/artist/some-track",
      parsed: { platform: "soundcloud", videoId: "https://soundcloud.com/artist/some-track" },
    }));
    expect(sc.canSubmit).toBe(true);
    expect(sc.buildData()?.platform).toBe("soundcloud");
  });

  it("A7: canSubmit stays true with empty artistName and songTitle as long as a cue exists", () => {
    const result = capturePayload(baseParams({ artistName: "", songTitle: "" }));

    expect(result.canSubmit).toBe(true);
  });

  it("A9: canSubmit is false when any cue is below the 0.1s minimum duration (#20)", () => {
    const zero = capturePayload(baseParams({
      cues: [{ id: "cue-1", startSec: 42, endSec: 42, text: "x", originalText: "" }],
    }));
    expect(zero.canSubmit).toBe(false);

    const collapsedSecond = capturePayload(baseParams({
      cues: [
        { id: "cue-1", startSec: 42, endSec: 47, text: "x", originalText: "" },
        { id: "cue-2", startSec: 47, endSec: 47, text: "y", originalText: "" },
      ],
    }));
    expect(collapsedSecond.canSubmit).toBe(false);

    const minimum = capturePayload(baseParams({
      cues: [{ id: "cue-1", startSec: 42, endSec: 42.1, text: "x", originalText: "" }],
    }));
    expect(minimum.canSubmit).toBe(true);
  });

  // Note: capturePayload performs an independent renderToString on each
  // call, so this checks that a re-render with different inputs follows
  // those inputs — not a useMemo recalculation within one hook instance.
  it("A8: re-rendering with changed inputs (filled, then cleared) makes previewPost follow the new inputs", () => {
    const filled = capturePayload(baseParams({ artistName: "Rick Astley", songTitle: "Never Gonna Give You Up" }));
    expect(filled.previewPost.artistName).toBe("Rick Astley");
    expect(filled.previewPost.songTitle).toBe("Never Gonna Give You Up");

    const cleared = capturePayload(baseParams({ artistName: "", songTitle: "" }));
    expect(cleared.previewPost.artistName).toBe("");
    expect(cleared.previewPost.songTitle).toBe("");
  });
});
