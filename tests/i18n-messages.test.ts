import { describe, expect, it } from "vitest";
import en from "../src/i18n/en";
import ja from "../src/i18n/ja";

function countOccurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

function flattenKeys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value as Record<string, unknown>)
    .flatMap(([key, child]) => flattenKeys(child, prefix ? `${prefix}.${key}` : key))
    .sort();
}

describe("i18n messages for #10 filter hints and preview label", () => {
  it("D1: en and ja both define non-empty filter hints and notEntered label", () => {
    for (const messages of [en, ja]) {
      expect(messages.search.filterToHint.trim().length).toBeGreaterThan(0);
      expect(messages.search.filterFromHint.trim().length).toBeGreaterThan(0);
      expect(messages.postCard.notEntered.trim().length).toBeGreaterThan(0);
    }
  });

  it("D2: filter hints contain exactly one {lang} placeholder in both en and ja", () => {
    for (const messages of [en, ja]) {
      expect(countOccurrences(messages.search.filterToHint, "{lang}")).toBe(1);
      expect(countOccurrences(messages.search.filterFromHint, "{lang}")).toBe(1);
    }
  });

  it("D3: notEntered contains no placeholder in either en or ja", () => {
    for (const messages of [en, ja]) {
      expect(messages.postCard.notEntered).not.toContain("{");
      expect(messages.postCard.notEntered).not.toContain("}");
    }
  });

  it("D4: en and ja expose exactly the same set of message keys", () => {
    expect(flattenKeys(ja)).toEqual(flattenKeys(en));
  });
});

describe("i18n messages for #12 video link label and pickup intro templates", () => {
  it("U-1: postCard.videoLink is non-empty with no placeholder in both en and ja", () => {
    for (const messages of [en, ja]) {
      expect(messages.postCard.videoLink.trim().length).toBeGreaterThan(0);
      expect(messages.postCard.videoLink).not.toContain("{");
      expect(messages.postCard.videoLink).not.toContain("}");
    }
  });

  it("U-2: pickup intro templates contain each part placeholder exactly once and no legacy names", () => {
    for (const messages of [en, ja]) {
      for (const template of [messages.pickup.intro, messages.pickup.introFirst]) {
        expect(countOccurrences(template, "{artistPart}")).toBe(1);
        expect(countOccurrences(template, "{yearPart}")).toBe(1);
        expect(countOccurrences(template, "{songPart}")).toBe(1);
        expect(template).not.toContain("{artistName}");
        expect(template).not.toContain("{songTitle}");
        expect(template).not.toContain("{year}");
      }
    }
  });

  it("U-3: pickup intro fallbacks are non-empty with no placeholder in both en and ja", () => {
    for (const messages of [en, ja]) {
      for (const fallback of [messages.pickup.introFallback, messages.pickup.introFirstFallback]) {
        expect(fallback.trim().length).toBeGreaterThan(0);
        expect(fallback).not.toContain("{");
        expect(fallback).not.toContain("}");
      }
    }
  });
});

describe("i18n messages for #19 unsupported-platform notice", () => {
  it("editor.urlUnsupported is non-empty with no placeholder in both en and ja", () => {
    for (const messages of [en, ja]) {
      expect(messages.editor.urlUnsupported.trim().length).toBeGreaterThan(0);
      expect(messages.editor.urlUnsupported).not.toContain("{");
      expect(messages.editor.urlUnsupported).not.toContain("}");
    }
  });

  it("editor.urlUnsupported names the supported platforms in both en and ja", () => {
    expect(en.editor.urlUnsupported).toContain("YouTube");
    expect(en.editor.urlUnsupported).toContain("niconico");
    expect(en.editor.urlUnsupported).toContain("SoundCloud");
    expect(ja.editor.urlUnsupported).toContain("YouTube");
    expect(ja.editor.urlUnsupported).toContain("ニコニコ");
    expect(ja.editor.urlUnsupported).toContain("SoundCloud");
  });
});
