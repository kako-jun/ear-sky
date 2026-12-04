import { describe, expect, it } from "vitest";
import { buildPickupIntro, buildPickupShareTitle } from "../src/components/PickupCorner";
import en from "../src/i18n/en";
import ja from "../src/i18n/ja";
import type { PickupEntry } from "../src/types";

function pick(overrides: Partial<PickupEntry>): PickupEntry {
  return {
    artistName: "",
    songTitle: "",
    year: 0,
    misheardText: "misheard",
    videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    startSec: 0,
    endSec: 5,
    banter: [],
    ...overrides,
  };
}

// Representative non-first pick (index > 0): uses pickup.intro / introFallback.
function introFor(locale: "ja" | "en", entry: PickupEntry): string {
  const messages = locale === "ja" ? ja : en;
  return buildPickupIntro(messages.pickup.intro, messages.pickup.introFallback, locale, entry);
}

function introFirstFor(locale: "ja" | "en", entry: PickupEntry): string {
  const messages = locale === "ja" ? ja : en;
  return buildPickupIntro(messages.pickup.introFirst, messages.pickup.introFirstFallback, locale, entry);
}

const A = "A";
const S = "S";
const Y = 2000;

// Table C: intro assembled from the non-empty artist/song/year parts only.
const tableC: Array<{
  id: string;
  entry: PickupEntry;
  ja: string;
  en: string;
}> = [
  {
    id: "C1",
    entry: pick({ artistName: A, songTitle: S, year: Y }),
    ja: `続いては${A}、${Y}年の「${S}」です。`,
    en: `Next up: "${S}" by ${A}, ${Y}.`,
  },
  {
    id: "C2",
    entry: pick({ artistName: A, songTitle: S }),
    ja: `続いては${A}、「${S}」です。`,
    en: `Next up: "${S}" by ${A}.`,
  },
  {
    id: "C3",
    entry: pick({ artistName: A, year: Y }),
    ja: `続いては${A}、${Y}年です。`,
    en: `Next up: ${A}, ${Y}.`,
  },
  {
    id: "C4",
    entry: pick({ artistName: A }),
    ja: `続いては${A}です。`,
    en: `Next up: ${A}.`,
  },
  {
    id: "C5",
    entry: pick({ songTitle: S, year: Y }),
    ja: `続いては${Y}年の「${S}」です。`,
    en: `Next up: "${S}", ${Y}.`,
  },
  {
    id: "C6",
    entry: pick({ songTitle: S }),
    ja: `続いては「${S}」です。`,
    en: `Next up: "${S}".`,
  },
  {
    id: "C7",
    entry: pick({ year: Y }),
    ja: `続いては${Y}年です。`,
    en: `Next up: ${Y}.`,
  },
];

describe("buildPickupIntro part assembly (#12)", () => {
  tableC.forEach((row, index) => {
    it(`P-${index * 2 + 1}: ${row.id} (ja) builds exactly "${row.ja}"`, () => {
      expect(introFor("ja", row.entry)).toBe(row.ja);
    });
    it(`P-${index * 2 + 2}: ${row.id} (en) builds exactly "${row.en}"`, () => {
      expect(introFor("en", row.entry)).toBe(row.en);
    });
  });

  it("P-15: C8 all parts empty (ja) returns the introFallback sentence itself", () => {
    expect(introFor("ja", pick({}))).toBe(ja.pickup.introFallback);
  });

  it("P-16: C8 all parts empty (en) returns the introFallback sentence itself", () => {
    expect(introFor("en", pick({}))).toBe(en.pickup.introFallback);
  });

  it("P-17a: index=0 all-empty pick (ja) uses introFirstFallback, not introFallback", () => {
    expect(introFirstFor("ja", pick({}))).toBe(ja.pickup.introFirstFallback);
  });

  it("P-17b: index=0 all-empty pick (en) uses introFirstFallback, not introFallback", () => {
    expect(introFirstFor("en", pick({}))).toBe(en.pickup.introFirstFallback);
  });

  it("P-17c: index=0 with parts (ja) only swaps the prefix to まずは", () => {
    expect(introFirstFor("ja", pick({ artistName: A, songTitle: S, year: Y }))).toBe(
      `まずは${A}、${Y}年の「${S}」です。`,
    );
  });

  it("P-17d: index=0 with parts (en) only swaps the prefix to First up:", () => {
    expect(introFirstFor("en", pick({ artistName: A, songTitle: S, year: Y }))).toBe(
      `First up: "${S}" by ${A}, ${Y}.`,
    );
  });

  it("P-18a: a full-width-space-only artist (ja) counts as empty and falls back", () => {
    expect(introFor("ja", pick({ artistName: "　" }))).toBe(ja.pickup.introFallback);
  });

  it("P-18b: a full-width-space-only artist (en) counts as empty and falls back", () => {
    expect(introFor("en", pick({ artistName: "　" }))).toBe(en.pickup.introFallback);
  });

  it("P-19a: year=-1 with a song and no artist (ja) drops the year part entirely", () => {
    expect(introFor("ja", pick({ songTitle: S, year: -1 }))).toBe(`続いては「${S}」です。`);
  });

  it("P-19b: year=0 with a song and no artist (ja) drops the year part entirely", () => {
    expect(introFor("ja", pick({ songTitle: S, year: 0 }))).toBe(`続いては「${S}」です。`);
  });

  it("P-19c: year=1 with a song and no artist (ja) renders the year as 1年の before the song", () => {
    expect(introFor("ja", pick({ songTitle: S, year: 1 }))).toBe(`続いては1年の「${S}」です。`);
  });

  it("P-19d: year=-1 with a song and no artist (en) drops the year part entirely", () => {
    expect(introFor("en", pick({ songTitle: S, year: -1 }))).toBe(`Next up: "${S}".`);
  });

  it("P-19e: year=0 with a song and no artist (en) drops the year part entirely", () => {
    expect(introFor("en", pick({ songTitle: S, year: 0 }))).toBe(`Next up: "${S}".`);
  });

  it("P-19f: year=1 with a song and no artist (en) appends the year after a comma", () => {
    expect(introFor("en", pick({ songTitle: S, year: 1 }))).toBe(`Next up: "${S}", 1.`);
  });

  it("P-20a: an artist with surrounding spaces (ja) is rendered without them", () => {
    expect(introFor("ja", pick({ artistName: "  A  " }))).toBe(`続いては${A}です。`);
  });

  it("P-20b: an artist with surrounding spaces (en) is rendered without them", () => {
    expect(introFor("en", pick({ artistName: "  A  " }))).toBe(`Next up: ${A}.`);
  });
});

// Table E: share title appends the artist only when it is non-empty.
describe("buildPickupShareTitle artist suffix (#12)", () => {
  it("S-1: an artist present appends it after an em dash", () => {
    expect(buildPickupShareTitle("misheard", A)).toBe(`"misheard" — ${A}`);
  });

  it("S-2: an empty artist leaves the quoted misheard text alone, with no dangling dash", () => {
    expect(buildPickupShareTitle("misheard", "")).toBe(`"misheard"`);
  });

  it("S-3: a half-width-space-only artist counts as empty", () => {
    expect(buildPickupShareTitle("misheard", "   ")).toBe(`"misheard"`);
  });

  it("S-4: a full-width-space-only artist counts as empty", () => {
    expect(buildPickupShareTitle("misheard", "　")).toBe(`"misheard"`);
  });

  it("S-5: an artist with surrounding spaces is rendered without them", () => {
    expect(buildPickupShareTitle("misheard", "  A  ")).toBe(`"misheard" — ${A}`);
  });
});
