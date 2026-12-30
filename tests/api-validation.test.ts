import { describe, expect, it } from "vitest";
import { app } from "../functions/api/[[route]]";

interface CapturedStatement {
  sql: string;
  args: unknown[];
}

class FakeStatement {
  args: unknown[] = [];

  constructor(
    private readonly db: FakeD1Database,
    readonly sql: string,
  ) {}

  bind(...args: unknown[]) {
    this.args = args;
    return this;
  }

  async first() {
    this.db.executed.push({ sql: this.sql, args: this.args });
    if (this.sql.includes("COUNT(*) as cnt FROM posts WHERE ip_hash")) return { cnt: 0 };
    if (this.sql.includes("SELECT id FROM posts WHERE id")) return { id: "post-1" };
    return null;
  }

  async all() {
    this.db.executed.push({ sql: this.sql, args: this.args });
    return { results: [] };
  }

  async run() {
    this.db.executed.push({ sql: this.sql, args: this.args });
    return { success: true };
  }
}

class FakeD1Database {
  executed: CapturedStatement[] = [];
  batched: CapturedStatement[][] = [];

  prepare(sql: string) {
    return new FakeStatement(this, sql);
  }

  async batch(statements: FakeStatement[]) {
    this.batched.push(statements.map((statement) => ({
      sql: statement.sql,
      args: statement.args,
    })));
    return [];
  }
}

function createDb() {
  return new FakeD1Database() as unknown as D1Database & FakeD1Database;
}

const validPost = {
  videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
  platform: "youtube",
  videoId: "dQw4w9WgXcQ",
  startSec: 42,
  endSec: 47,
  misheardText: "Never gonna give you soup",
  originalText: "Never gonna give you up",
  artistName: "Rick Astley",
  songTitle: "Never Gonna Give You Up",
  sourceLang: "en",
  targetLang: "ja",
  nickname: "tester",
  deleteKey: "secret",
  era: "1987",
  comment: "A classic kitchen hallucination",
  cues: [
    {
      text: "Never gonna give you soup",
      originalText: "Never gonna give you up",
      showAt: 42,
      duration: 5,
    },
  ],
  tags: ["anime", "bogus", "pop", "metal", "game"],
};

async function requestApi(path: string, body: unknown, db = createDb()) {
  const response = await app.request(
    path,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "cf-connecting-ip": "203.0.113.10",
      },
      body: JSON.stringify(body),
    },
    { DB: db },
  );
  return { response, db };
}

describe("POST /api/posts validation", () => {
  it("accepts a valid post and filters tags to known IDs with the server max", async () => {
    const { response, db } = await requestApi("/api/posts", validPost);

    expect(response.status).toBe(201);
    const [batch] = db.batched;
    expect(batch).toBeTruthy();
    const tagStatements = batch.filter((statement) => statement.sql.includes("INSERT INTO post_tags"));
    expect(tagStatements.map((statement) => statement.args[1])).toEqual(["anime", "pop", "metal"]);
  });

  it("rejects unknown platforms", async () => {
    const { response } = await requestApi("/api/posts", { ...validPost, platform: "vimeo" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid platform" });
  });

  it("rejects platform 'other' posts and creates nothing (#19)", async () => {
    const { response, db } = await requestApi("/api/posts", {
      ...validPost,
      videoUrl: "https://example.com/video",
      platform: "other",
      videoId: "https://example.com/video",
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "unsupported platform" });
    expect(db.batched).toEqual([]);
  });

  it("accepts a niconico post (#19)", async () => {
    const { response, db } = await requestApi("/api/posts", {
      ...validPost,
      videoUrl: "https://www.nicovideo.jp/watch/sm7726181",
      platform: "niconico",
      videoId: "sm7726181",
    });

    expect(response.status).toBe(201);
    expect(db.batched).toHaveLength(1);
  });

  it("accepts a soundcloud post (#19)", async () => {
    const { response, db } = await requestApi("/api/posts", {
      ...validPost,
      videoUrl: "https://soundcloud.com/artist/some-track",
      platform: "soundcloud",
      videoId: "https://soundcloud.com/artist/some-track",
    });

    expect(response.status).toBe(201);
    expect(db.batched).toHaveLength(1);
  });

  it("rejects non-http URLs", async () => {
    const { response } = await requestApi("/api/posts", { ...validPost, videoUrl: "javascript:alert(1)" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid URL" });
  });

  it("rejects overlong time ranges", async () => {
    const { response } = await requestApi("/api/posts", { ...validPost, startSec: 1, endSec: 302 });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid time range" });
  });

  it("rejects missing cues", async () => {
    const { response } = await requestApi("/api/posts", { ...validPost, cues: [] });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "at least one cue is required" });
  });
});

function insertedArtistAndSong(db: ReturnType<typeof createDb>) {
  const [batch] = db.batched;
  expect(batch).toBeTruthy();
  const statement = batch.find((s) => s.sql.includes("INSERT INTO posts"));
  expect(statement).toBeTruthy();
  // Resolve the bind positions from the INSERT statement's own column list
  // instead of fixed indices, so a column reorder does not silently break
  // this helper. Missing columns fail loudly here.
  // Assumption: the regex below captures the column list with [^)]+, so if
  // the column list ever contains an expression with parentheses (e.g. a
  // generated column), it cannot capture the full column list. In that case
  // parsing fails and this helper throws explicitly instead of guessing.
  const columnList = /INSERT INTO posts\s*\(([^)]+)\)/.exec(statement!.sql)?.[1];
  if (!columnList) {
    throw new Error(`could not parse the column list from INSERT INTO posts SQL: ${statement!.sql}`);
  }
  const columns = columnList.split(",").map((column) => column.trim());
  const artistIndex = columns.indexOf("artist_name");
  const songIndex = columns.indexOf("song_title");
  if (artistIndex === -1 || songIndex === -1) {
    throw new Error(`artist_name / song_title not found in INSERT INTO posts columns: ${columns.join(", ")}`);
  }
  return { artistName: statement!.args[artistIndex], songTitle: statement!.args[songIndex] };
}

describe("POST /api/posts artistName / songTitle handling (#10)", () => {
  it("B1: accepts empty artistName and songTitle and stores them as empty strings", async () => {
    const { response, db } = await requestApi("/api/posts", { ...validPost, artistName: "", songTitle: "" });

    expect(response.status).toBe(201);
    expect(insertedArtistAndSong(db)).toEqual({ artistName: "", songTitle: "" });
  });

  it("B2: accepts a post with artistName and songTitle omitted and stores empty strings", async () => {
    const body: Record<string, unknown> = { ...validPost };
    delete body.artistName;
    delete body.songTitle;
    const { response, db } = await requestApi("/api/posts", body);

    expect(response.status).toBe(201);
    expect(insertedArtistAndSong(db)).toEqual({ artistName: "", songTitle: "" });
  });

  it("B3: accepts null artistName and songTitle and stores empty strings", async () => {
    const { response, db } = await requestApi("/api/posts", { ...validPost, artistName: null, songTitle: null });

    expect(response.status).toBe(201);
    expect(insertedArtistAndSong(db)).toEqual({ artistName: "", songTitle: "" });
  });

  it("B4: trims whitespace-only artistName and songTitle to empty strings", async () => {
    const { response, db } = await requestApi("/api/posts", { ...validPost, artistName: "   ", songTitle: "   " });

    expect(response.status).toBe(201);
    expect(insertedArtistAndSong(db)).toEqual({ artistName: "", songTitle: "" });
  });

  it("B5: stores 89-character artistName and songTitle without truncation", async () => {
    const artistName = "a".repeat(89);
    const songTitle = "b".repeat(89);
    const { response, db } = await requestApi("/api/posts", { ...validPost, artistName, songTitle });

    expect(response.status).toBe(201);
    expect(insertedArtistAndSong(db)).toEqual({ artistName, songTitle });
  });

  it("B6: stores 90-character artistName and songTitle without truncation at the boundary", async () => {
    const artistName = "a".repeat(90);
    const songTitle = "b".repeat(90);
    const { response, db } = await requestApi("/api/posts", { ...validPost, artistName, songTitle });

    expect(response.status).toBe(201);
    expect(insertedArtistAndSong(db)).toEqual({ artistName, songTitle });
  });

  it("B7: truncates 91-character artistName and songTitle to 90 characters instead of rejecting", async () => {
    const { response, db } = await requestApi("/api/posts", {
      ...validPost,
      artistName: "a".repeat(91),
      songTitle: "b".repeat(91),
    });

    expect(response.status).toBe(201);
    expect(insertedArtistAndSong(db)).toEqual({
      artistName: "a".repeat(90),
      songTitle: "b".repeat(90),
    });
  });

  it("B8: stores a literal '-' artistName and songTitle as-is without special handling", async () => {
    const { response, db } = await requestApi("/api/posts", { ...validPost, artistName: "-", songTitle: "-" });

    expect(response.status).toBe(201);
    expect(insertedArtistAndSong(db)).toEqual({ artistName: "-", songTitle: "-" });
  });

  it("B9: still rejects an empty misheardText with 400 even when artistName and songTitle are empty", async () => {
    const { response } = await requestApi("/api/posts", {
      ...validPost,
      artistName: "",
      songTitle: "",
      misheardText: "",
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "missing required fields" });
  });
});

describe("PUT /api/posts/:id/reaction validation", () => {
  it("rejects emoji outside the curated set before touching D1", async () => {
    const db = createDb();
    const response = await app.request(
      "/api/posts/post-1/reaction",
      {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "203.0.113.10",
        },
        body: JSON.stringify({ emoji: "🔥" }),
      },
      { DB: db },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid emoji" });
    expect(db.executed).toEqual([]);
    expect(db.batched).toEqual([]);
  });
});
