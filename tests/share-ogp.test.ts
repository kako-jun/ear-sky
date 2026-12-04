import { describe, expect, it } from "vitest";
import { onRequest } from "../functions/share/[id]";

// Minimal D1 stand-in for the share function: prepare().bind().first()
// returns the configured row (or null), following the FakeD1 pattern used
// in tests/api-validation.test.ts.
interface ShareRow {
  artist_name: string | null;
  song_title: string | null;
  platform: string;
  video_id: string;
}

class FakeStatement {
  constructor(private readonly row: ShareRow | null) {}

  bind() {
    return this;
  }

  async first() {
    return this.row;
  }
}

class FakeD1Database {
  constructor(private readonly row: ShareRow | null) {}

  prepare() {
    return new FakeStatement(this.row);
  }
}

const POST_ID = "11111111-2222-3333-4444-555555555555";
const BOT_UA = "Twitterbot/1.0";
const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

type Handler = (context: unknown) => Promise<Response>;
const handler = onRequest as unknown as Handler;

async function requestShare({
  row,
  userAgent = BOT_UA,
  acceptLanguage,
}: {
  row: ShareRow | null;
  userAgent?: string;
  acceptLanguage?: string;
}) {
  const headers: Record<string, string> = { "User-Agent": userAgent };
  if (acceptLanguage) headers["Accept-Language"] = acceptLanguage;
  const db = new FakeD1Database(row) as unknown as D1Database;
  return handler({
    params: { id: POST_ID },
    request: new Request(`https://ear-sky.llll-ll.com/share/${POST_ID}`, { headers }),
    env: { DB: db },
  });
}

function rowWith(artistName: string | null, songTitle: string | null): ShareRow {
  return { artist_name: artistName, song_title: songTitle, platform: "youtube", video_id: "dQw4w9WgXcQ" };
}

async function expectBotTitle(row: ShareRow, acceptLanguage: string, expectedTitle: string) {
  const response = await requestShare({ row, acceptLanguage });
  expect(response.status).toBe(200);
  const html = await response.text();
  expect(html).toContain(`<title>${expectedTitle}</title>`);
  expect(html).toContain(`<meta property="og:title" content="${expectedTitle}" />`);
}

// Table A: title built from the non-empty (post-trim) artist/song parts.
const tableA: Array<{
  id: string;
  artist: string;
  song: string;
  acceptLanguage: string;
  expectedTitle: string;
}> = [
  { id: "O-1", artist: "A", song: "S", acceptLanguage: "ja-JP", expectedTitle: "A「S」の空耳" },
  { id: "O-2", artist: "A", song: "S", acceptLanguage: "en-US", expectedTitle: 'Misheard lyrics: A — "S"' },
  { id: "O-3", artist: "", song: "S", acceptLanguage: "ja-JP", expectedTitle: "「S」の空耳" },
  { id: "O-4", artist: "", song: "S", acceptLanguage: "en-US", expectedTitle: 'Misheard lyrics: "S"' },
  { id: "O-5", artist: "A", song: "", acceptLanguage: "ja-JP", expectedTitle: "Aの空耳" },
  { id: "O-6", artist: "A", song: "", acceptLanguage: "en-US", expectedTitle: "Misheard lyrics: A" },
  { id: "O-7", artist: "", song: "", acceptLanguage: "ja-JP", expectedTitle: "Ear in the Sky Diamond — イヤスカ" },
  { id: "O-8", artist: "", song: "", acceptLanguage: "en-US", expectedTitle: "Ear in the Sky Diamond" },
];

describe("share OGP title assembly (#12)", () => {
  for (const row of tableA) {
    it(`${row.id}: artist=${JSON.stringify(row.artist)} song=${JSON.stringify(row.song)} (${row.acceptLanguage}) titles as "${row.expectedTitle}"`, async () => {
      await expectBotTitle(rowWith(row.artist, row.song), row.acceptLanguage, row.expectedTitle);
    });
  }

  it("O-9: a whitespace-only artist counts as empty and drops out of the title", async () => {
    await expectBotTitle(rowWith("   ", "S"), "ja-JP", "「S」の空耳");
  });

  it("O-10: null artist/song in the DB row fall back to the no-parts title without throwing", async () => {
    await expectBotTitle(rowWith(null, null), "ja-JP", "Ear in the Sky Diamond — イヤスカ");
    await expectBotTitle(rowWith(null, null), "en-US", "Ear in the Sky Diamond");
  });

  it("O-11: legacy '-' artist and song keep the conventional ja title format", async () => {
    await expectBotTitle(rowWith("-", "-"), "ja-JP", "-「-」の空耳");
  });

  it("O-12: HTML metacharacters in the artist are escaped and never appear raw in the title", async () => {
    const response = await requestShare({ row: rowWith('<b>"&', ""), acceptLanguage: "ja-JP" });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("<title>&lt;b&gt;&quot;&amp;の空耳</title>");
    expect(html).not.toContain("<b>");
  });

  it("O-13: surrounding whitespace is trimmed before the artist is escaped into the title", async () => {
    const response = await requestShare({ row: rowWith("  <b>  ", ""), acceptLanguage: "ja-JP" });
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("<title>&lt;b&gt;の空耳</title>");
  });

  it("O-14: a missing DB row redirects bots to the top page (regression)", async () => {
    const response = await requestShare({ row: null, acceptLanguage: "ja-JP" });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://ear-sky.llll-ll.com/");
  });

  it("O-15: a non-bot user agent redirects to the SPA post anchor (regression)", async () => {
    const response = await requestShare({ row: rowWith("A", "S"), userAgent: BROWSER_UA });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(`https://ear-sky.llll-ll.com/#post-${POST_ID}`);
  });
});
