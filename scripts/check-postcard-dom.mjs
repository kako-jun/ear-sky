import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";

// DOM checks for #12: PostCard display branches (editor preview vs feed),
// the Pickup intro fallback, and the search language-filter accessible names.
// Follows the shape of scripts/check-editor-ui.mjs (vite preview + Playwright
// + mocked /api/posts + throw-style assertions). On machines without the
// Playwright-bundled Chromium, point CHROMIUM_EXECUTABLE_PATH at a local
// Chrome/Chromium binary; CI leaves it unset and uses the bundled one.

const port = 4175;
const baseUrl = `http://127.0.0.1:${port}/`;
const YOUTUBE_URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(process) {
  // 60s (not the 15s of the older checks): vite preview can start slowly
  // on a loaded machine, and this script runs more scenarios than they do.
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (process.exitCode !== null) break;
    try {
      const res = await fetch(baseUrl, { cache: "no-store" });
      if (res.ok) return;
    } catch {
      // Server is still starting.
    }
    await wait(250);
  }
  throw new Error(`Vite preview did not start at ${baseUrl}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function countOccurrences(text, needle) {
  return text.split(needle).length - 1;
}

let postSeq = 0;
function makePost(overrides = {}) {
  postSeq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(postSeq).padStart(12, "0")}`,
    videoUrl: YOUTUBE_URL,
    platform: "youtube",
    videoId: "dQw4w9WgXcQ",
    startSec: 0,
    endSec: 5,
    misheardText: "misheard text",
    originalText: "original text",
    artistName: "",
    songTitle: "",
    sourceLang: "en",
    targetLang: "ja",
    nickname: "tester",
    likes: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    reactions: {},
    totalReactions: 0,
    playCount: 0,
    cues: [{ text: "misheard text", originalText: "original text", showAt: 0, duration: 5 }],
    tags: [],
    ...overrides,
  };
}

function makePick(overrides = {}) {
  return {
    artistName: "",
    songTitle: "",
    year: 0,
    misheardText: "misheard text",
    originalText: "original text",
    videoUrl: YOUTUBE_URL,
    startSec: 0,
    endSec: 5,
    banter: [],
    ...overrides,
  };
}

// Opens a fresh context/page for one scenario: locale pinned through the
// app's localStorage root key, API + pickup JSON mocked, external embeds
// stubbed so nothing leaves the machine. D-9: any pageerror or console
// error collected during the scenario fails it.
async function openScenario(browser, { locale = "ja", posts = [], pickup = null, viewportWidth = 390 } = {}) {
  // Block the app's service worker: once it activates it re-fetches
  // same-origin non-API requests (e.g. /pickups/*.json) itself, and those
  // fetches bypass page.route, which would make the mocks below racy.
  const context = await browser.newContext({
    viewport: { width: viewportWidth, height: 900 },
    serviceWorkers: "block",
  });
  await context.addInitScript((loc) => {
    localStorage.setItem("ear-sky", JSON.stringify({ locale: loc }));
  }, locale);
  const page = await context.newPage();

  const errors = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") {
      const url = message.location()?.url;
      errors.push(`console: ${message.text()}${url ? ` (${url})` : ""}`);
    }
  });
  page.on("requestfailed", (request) => {
    errors.push(`requestfailed: ${request.url()} ${request.failure()?.errorText ?? ""}`);
  });

  await page.route("**/api/posts**", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ posts, total: posts.length, limit: 10, offset: 0 }),
      });
      return;
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });

  await page.route("**/pickups/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/pickups/index.json")) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(pickup ? [pickup.id] : []),
      });
      return;
    }
    if (pickup && url.includes(`/pickups/${pickup.id}.json`)) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(pickup),
      });
      return;
    }
    await route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  });

  // oEmbed title lookup: answer with no title so the editor fields stay
  // exactly as the scenario typed them. RegExp routes (not globs) so the
  // host match cannot silently miss and leak a real network request.
  await page.route(/noembed\.com/, async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
  // YouTube thumbnail / IFrame API: never hit the network from checks.
  await page.route(/img\.youtube\.com/, async (route) => {
    await route.fulfill({ status: 200, contentType: "image/png", body: TINY_PNG });
  });
  await page.route(/youtube\.com\/iframe_api/, async (route) => {
    await route.fulfill({ status: 200, contentType: "application/javascript", body: "" });
  });
  // index.html loads the nostalgic visit-counter component on every page;
  // stub it so D-9 measures this app's own errors, not a third-party counter.
  await page.route(/nostalgic\.llll-ll\.com/, async (route) => {
    await route.fulfill({ status: 200, contentType: "application/javascript", body: "" });
  });

  return {
    page,
    async close() {
      // D-9 ordering: assert BEFORE context.close(). Closing aborts any
      // in-flight request, and that abort would otherwise land in the
      // requestfailed list after the fact and fail an otherwise clean
      // scenario (false positive). Errors are only collected while the
      // scenario itself runs, so nothing needs filtering by request type.
      // The context is closed in a finally so a D-9 failure does not leak
      // the context either.
      try {
        assert(errors.length === 0, `D-9: page/console errors during scenario: ${errors.join(" | ")}`);
      } finally {
        await context.close();
      }
    },
  };
}

// Runs one scenario and always runs its D-9 check in the finally path:
// if the scenario body throws, close() (and thus the D-9 assertion over
// the collected page/console/request errors) still runs instead of being
// skipped. Error precedence: the body's original error stays primary —
// a close() failure on top of it (whether from the D-9 assertion or from
// closing the context itself) is reported alongside it, never instead of
// it — while a close() failure on its own still fails the scenario.
async function runScenario(browser, options, body) {
  const { page, close } = await openScenario(browser, options);
  let primaryError;
  try {
    await body(page);
  } catch (error) {
    primaryError = error;
  }
  try {
    await close();
  } catch (d9Error) {
    if (primaryError) {
      console.error(`close() also failed for the failed scenario: ${d9Error.message}`);
      primaryError.message = `${primaryError.message} (additionally, close() also failed: ${d9Error.message})`;
    } else {
      primaryError = d9Error;
    }
  }
  if (primaryError) throw primaryError;
}

// Tab clicks can stall on Playwright's actionability checks when the
// machine is heavily loaded (the animated background keeps frames busy);
// fall back to a DOM click, which still goes through React's onClick.
async function clickTab(page, namePattern) {
  const tab = page.getByRole("tab", { name: namePattern });
  await tab.waitFor({ state: "visible", timeout: 30_000 });
  try {
    await tab.click({ timeout: 15_000 });
  } catch {
    await tab.evaluate((el) => el.click());
  }
}

async function gotoFeed(page) {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
}

async function feedCard(page, post) {
  const wrapper = page.locator(`#post-${post.id}`);
  await wrapper.waitFor({ state: "visible", timeout: 30_000 });
  return wrapper.locator("article");
}

async function gotoEditorPreview(page) {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await clickTab(page, /Post|投稿する/);
  await page.locator("#post-editor-url").fill(YOUTUBE_URL);
  const article = page.locator("article").first();
  await article.waitFor({ state: "visible", timeout: 30_000 });
  return article;
}

// Pickup intro bubbles, identified by structure rather than by the
// max-w-[80%] utility class (banter bubbles share that class, so a class
// match could silently start counting the wrong bubbles): inside each
// pick's <article>, the intro row is the row whose first child is the
// master's aria-hidden avatar, and the bubble is the avatar's sibling div.
function introBubbles(page) {
  return page.locator('xpath=//article/div[div[1][@aria-hidden="true"]]/div[2]');
}

async function gotoSearch(page) {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await clickTab(page, /Search|検索/);
}

// Spawn vite's entry point directly (not via npx) so the ChildProcess PID
// is the preview server itself and preview.kill() in the finally block
// reliably stops exactly the process this script started.
const viteEntry = new URL("../node_modules/vite/bin/vite.js", import.meta.url).pathname;
const preview = spawn(
  process.execPath,
  [viteEntry, "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  { stdio: "inherit" },
);

let browser;
const passed = [];
try {
  await waitForServer(preview);
  browser = await chromium.launch(
    process.env.CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }
      : {},
  );

  // D-1: editor preview with nothing entered shows まだ未入力 in both the
  // title position and the artist line.
  {
    await runScenario(browser, { locale: "ja" }, async (page) => {
    const article = await gotoEditorPreview(page);
    const text = await article.innerText();
    assertEqual(countOccurrences(text, "まだ未入力"), 2, "D-1: preview should show まだ未入力 twice");
    });
    passed.push("D-1");
  }

  // D-2: editor preview with only a YouTube URL: the video link text is
  // まだ未入力 (not the artist) and the link has no aria-label.
  {
    await runScenario(browser, { locale: "ja" }, async (page) => {
    const article = await gotoEditorPreview(page);
    const link = article.locator(`a[href="${YOUTUBE_URL}"]`);
    await link.waitFor({ state: "visible", timeout: 30_000 });
    assertEqual((await link.innerText()).trim(), "まだ未入力", "D-2: preview link text");
    assertEqual(await link.getAttribute("aria-label"), null, "D-2: preview link must not have an aria-label");
    });
    passed.push("D-2");
  }

  // D-10: editor preview in English shows "Not entered yet" exactly
  // twice (title position + artist line), matching D-1 in Japanese.
  {
    await runScenario(browser, { locale: "en" }, async (page) => {
    const article = await gotoEditorPreview(page);
    const text = await article.innerText();
    assertEqual(countOccurrences(text, "Not entered yet"), 2, "D-10: en preview should show Not entered yet twice");
    });
    passed.push("D-10");
  }

  // D-3: a feed post with both fields empty never shows まだ未入力.
  {
    const post = makePost();
    await runScenario(browser, { locale: "ja", posts: [post] }, async (page) => {
    await gotoFeed(page);
    const card = await feedCard(page, post);
    const text = await card.innerText();
    assert(!text.includes("まだ未入力"), "D-3: feed card must not contain まだ未入力");
    });
    passed.push("D-3");
  }

  // D-4: feed post with an empty title falls back to the artist as link text.
  {
    const post = makePost({ artistName: "Some Artist" });
    await runScenario(browser, { locale: "ja", posts: [post] }, async (page) => {
    await gotoFeed(page);
    const card = await feedCard(page, post);
    const link = card.locator(`a[href="${YOUTUBE_URL}"]`);
    assertEqual((await link.innerText()).trim(), "Some Artist", "D-4: feed link text should be the artist");
    assertEqual(await link.getAttribute("aria-label"), null, "D-4: link with text must not have an aria-label");
    });
    passed.push("D-4");
  }

  // D-5: feed post with both fields empty (ja) gets aria-label 動画を見る.
  {
    const post = makePost();
    await runScenario(browser, { locale: "ja", posts: [post] }, async (page) => {
    await gotoFeed(page);
    const card = await feedCard(page, post);
    const link = card.locator(`a[href="${YOUTUBE_URL}"]`);
    assertEqual((await link.innerText()).trim(), "", "D-5: link text should be empty");
    assertEqual(await link.getAttribute("aria-label"), "動画を見る", "D-5: ja aria-label");
    });
    passed.push("D-5");
  }

  // D-6: same in English gets aria-label "Watch the video".
  {
    const post = makePost();
    await runScenario(browser, { locale: "en", posts: [post] }, async (page) => {
    await gotoFeed(page);
    const card = await feedCard(page, post);
    const link = card.locator(`a[href="${YOUTUBE_URL}"]`);
    assertEqual(await link.getAttribute("aria-label"), "Watch the video", "D-6: en aria-label");
    });
    passed.push("D-6");
  }

  // D-7: an unparseable videoUrl renders the <p> branch: no link at all
  // and no まだ未入力 in a non-preview card.
  {
    const post = makePost({ videoUrl: "not a url" });
    await runScenario(browser, { locale: "ja", posts: [post] }, async (page) => {
    await gotoFeed(page);
    const card = await feedCard(page, post);
    assertEqual(await card.locator("a").count(), 0, "D-7: unparseable URL must not render a link");
    const text = await card.innerText();
    assert(!text.includes("まだ未入力"), "D-7: card must not contain まだ未入力");
    });
    passed.push("D-7");
  }

  // D-8: regression — a titled feed post uses the title as its link text.
  {
    const post = makePost({ artistName: "Someone", songTitle: "My Song" });
    await runScenario(browser, { locale: "ja", posts: [post] }, async (page) => {
    await gotoFeed(page);
    const card = await feedCard(page, post);
    const link = card.locator(`a[href="${YOUTUBE_URL}"]`);
    assertEqual((await link.innerText()).trim(), "My Song", "D-8: feed link text should be the title");
    });
    passed.push("D-8");
  }

  // D-11: a whitespace-only title (full-width space) counts as empty, so
  // a feed post with an artist falls back to the artist as link text —
  // the DOM counterpart of the trim checks covered for OGP/Pickup.
  {
    const post = makePost({ songTitle: "　", artistName: "Some Artist" });
    await runScenario(browser, { locale: "ja", posts: [post] }, async (page) => {
    await gotoFeed(page);
    const card = await feedCard(page, post);
    const link = card.locator(`a[href="${YOUTUBE_URL}"]`);
    assertEqual((await link.innerText()).trim(), "Some Artist", "D-11: whitespace-only title should fall back to the artist");
    assertEqual(await link.getAttribute("aria-label"), null, "D-11: link with text must not have an aria-label");
    });
    passed.push("D-11");
  }

  // D-12: title and artist both whitespace-only (full-width spaces) count
  // as both empty: the link text is empty and the aria-label appears.
  {
    const post = makePost({ songTitle: "　", artistName: "　" });
    await runScenario(browser, { locale: "ja", posts: [post] }, async (page) => {
    await gotoFeed(page);
    const card = await feedCard(page, post);
    const link = card.locator(`a[href="${YOUTUBE_URL}"]`);
    assertEqual((await link.innerText()).trim(), "", "D-12: link text should be empty");
    assertEqual(await link.getAttribute("aria-label"), "動画を見る", "D-12: ja aria-label");
    });
    passed.push("D-12");
  }

  // D-13: editor preview with a title typed in uses the title itself as
  // the link text (not まだ未入力) and needs no aria-label.
  {
    await runScenario(browser, { locale: "ja" }, async (page) => {
    const article = await gotoEditorPreview(page);
    await page.locator("#post-editor-song").fill("My Song");
    const link = article.locator(`a[href="${YOUTUBE_URL}"]`);
    await link.waitFor({ state: "visible", timeout: 30_000 });
    assertEqual((await link.innerText()).trim(), "My Song", "D-13: preview link text should be the typed title");
    assertEqual(await link.getAttribute("aria-label"), null, "D-13: preview link with text must not have an aria-label");
    });
    passed.push("D-13");
  }

  // D-14: an unparseable videoUrl with a title renders the <p> branch
  // (D-7 covers the no-title case): no link, and the title still shows.
  {
    const post = makePost({ videoUrl: "not a url", songTitle: "My Song" });
    await runScenario(browser, { locale: "ja", posts: [post] }, async (page) => {
    await gotoFeed(page);
    const card = await feedCard(page, post);
    assertEqual(await card.locator("a").count(), 0, "D-14: unparseable URL must not render a link");
    const title = card.locator("p", { hasText: "My Song" }).first();
    await title.waitFor({ state: "visible", timeout: 30_000 });
    assertEqual((await title.innerText()).trim(), "My Song", "D-14: <p> branch should show the title");
    });
    passed.push("D-14");
  }

  // D-15: mobile widths — a feed card whose link text is a long artist
  // name (empty title) must not overflow the viewport horizontally.
  // All four widths of the mobile-overflow guidelines set
  // (320/375/390/430) are covered here.
  for (const width of [320, 375, 390, 430]) {
    const post = makePost({
      artistName:
        "The Extremely Long Named Artist Collective Featuring Many Additional Performers And Special Guests",
    });
    await runScenario(browser, {
      locale: "ja",
      posts: [post],
      viewportWidth: width,
    }, async (page) => {
    await gotoFeed(page);
    const card = await feedCard(page, post);
    const link = card.locator(`a[href="${YOUTUBE_URL}"]`);
    await link.waitFor({ state: "visible", timeout: 30_000 });
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assertEqual(
      overflow.scrollWidth,
      overflow.innerWidth,
      `D-15: no horizontal overflow at ${width}px with a long artist link text`,
    );
    });
    passed.push(`D-15@${width}`);
  }

  // P-21: an all-empty pick renders the intro fallback sentences verbatim,
  // with no empty 「」 fragment left behind.
  {
    const pickup = {
      id: "2099-01",
      title: "テストピックアップ",
      publishedAt: "2099-01-01",
      picks: [makePick(), makePick()],
    };
    await runScenario(browser, { locale: "ja", pickup }, async (page) => {
    await gotoFeed(page);
    const bubbles = introBubbles(page);
    await bubbles.first().waitFor({ state: "visible", timeout: 30_000 });
    assertEqual(await bubbles.count(), 2, "P-21: expected two intro bubbles");
    assertEqual((await bubbles.nth(0).innerText()).trim(), "まずはこちらの曲です。", "P-21: first pick fallback");
    assertEqual((await bubbles.nth(1).innerText()).trim(), "続いてはこちらの曲です。", "P-21: second pick fallback");
    const bodyText = await page.locator("body").innerText();
    assert(!bodyText.includes("「」"), "P-21: page must not contain an empty 「」 fragment");
    });
    passed.push("P-21");
  }

  // P-22: an artist-only pick (index > 0) does not end its intro with a
  // dangling 読点 before です。
  {
    const pickup = {
      id: "2099-01",
      title: "テストピックアップ",
      publishedAt: "2099-01-01",
      picks: [makePick(), makePick({ artistName: "Solo Artist" })],
    };
    await runScenario(browser, { locale: "ja", pickup }, async (page) => {
    await gotoFeed(page);
    const bubbles = introBubbles(page);
    await bubbles.first().waitFor({ state: "visible", timeout: 30_000 });
    assertEqual(await bubbles.count(), 2, "P-22: expected two intro bubbles");
    const intro = (await bubbles.nth(1).innerText()).trim();
    assertEqual(intro, "続いてはSolo Artistです。", "P-22: artist-only intro");
    assert(!intro.includes("、です"), "P-22: intro must not contain a dangling 、 before です");
    });
    passed.push("P-22");
  }

  // F-1: ja "to" filter button — {lang} is replaced in label, aria-label
  // and title; the "all" button carries no aria-label.
  {
    await runScenario(browser, { locale: "ja" }, async (page) => {
    await gotoSearch(page);
    const to = page.locator('button[aria-label="→ JA: JAに聴こえる空耳だけ"]');
    await to.waitFor({ state: "visible", timeout: 30_000 });
    assertEqual((await to.innerText()).trim(), "→ JA", "F-1: to button label");
    assertEqual(await to.getAttribute("title"), "JAに聴こえる空耳だけ", "F-1: to button title must equal the hint");
    const all = page.getByRole("button", { name: "すべて", exact: true });
    assertEqual(await all.getAttribute("aria-label"), null, "F-1: all button must not have an aria-label");
    });
    passed.push("F-1");
  }

  // F-2: ja "from" filter button.
  {
    await runScenario(browser, { locale: "ja" }, async (page) => {
    await gotoSearch(page);
    const from = page.locator('button[aria-label="JA →: 原曲がJAのものだけ"]');
    await from.waitFor({ state: "visible", timeout: 30_000 });
    assertEqual((await from.innerText()).trim(), "JA →", "F-2: from button label");
    assertEqual(await from.getAttribute("title"), "原曲がJAのものだけ", "F-2: from button title must equal the hint");
    });
    passed.push("F-2");
  }

  // F-3: en "to" filter button — EN strings, no literal {lang} left over.
  {
    await runScenario(browser, { locale: "en" }, async (page) => {
    await gotoSearch(page);
    const to = page.locator('button[aria-label="→ EN: Only mishearings that sound like EN"]');
    await to.waitFor({ state: "visible", timeout: 30_000 });
    assertEqual((await to.innerText()).trim(), "→ EN", "F-3: to button label");
    assertEqual(await to.getAttribute("title"), "Only mishearings that sound like EN", "F-3: to button title");
    // exact: a substring match would also hit "originALLy" in the from hint.
    const all = page.getByRole("button", { name: "ALL", exact: true });
    assertEqual(await all.getAttribute("aria-label"), null, "F-3: all button must not have an aria-label");
    });
    passed.push("F-3");
  }

  // F-4: en "from" filter button.
  {
    await runScenario(browser, { locale: "en" }, async (page) => {
    await gotoSearch(page);
    const from = page.locator('button[aria-label="EN →: Only songs originally in EN"]');
    await from.waitFor({ state: "visible", timeout: 30_000 });
    assertEqual((await from.innerText()).trim(), "EN →", "F-4: from button label");
    assertEqual(await from.getAttribute("title"), "Only songs originally in EN", "F-4: from button title");
    });
    passed.push("F-4");
  }

  // F-5: switching the UI locale ja -> en rewrites the same button's
  // aria-label to the EN version.
  {
    await runScenario(browser, { locale: "ja" }, async (page) => {
    await gotoSearch(page);
    const jaTo = page.locator('button[aria-label="→ JA: JAに聴こえる空耳だけ"]');
    await jaTo.waitFor({ state: "visible", timeout: 30_000 });
    const toggle = page.getByRole("button", { name: "Switch language" });
    try {
      await toggle.click({ timeout: 15_000 });
    } catch {
      await toggle.evaluate((el) => el.click());
    }
    const enTo = page.locator('button[aria-label="→ EN: Only mishearings that sound like EN"]');
    await enTo.waitFor({ state: "visible", timeout: 30_000 });
    assertEqual(await page.locator('button[aria-label="→ JA: JAに聴こえる空耳だけ"]').count(), 0, "F-5: JA aria-label should be gone after switching");
    });
    passed.push("F-5");
  }

  // S-1 / S-2: native share from a post card and from a pickup carries the
  // #空耳 hashtag in `text` and leaves the /share/:id URL untouched.
  {
    const post = makePost();
    const pickup = {
      id: "2099-01",
      title: "テストピックアップ",
      publishedAt: "2099-01-01",
      picks: [makePick({ postId: post.id })],
    };
    await runScenario(browser, { locale: "ja", posts: [post], pickup }, async (page) => {
    await page.addInitScript(() => {
      window.__shared = [];
      navigator.share = async (data) => { window.__shared.push(data); };
    });
    // The pickup's share button only appears once playback passes the last
    // cue, so stand in a YouTube player that reports exactly that.
    await page.route(/youtube\.com\/iframe_api/, (route) =>
      route.fulfill({ status: 200, contentType: "application/javascript", body: `
        window.YT = { PlayerState: { PLAYING: 1 }, Player: class {
          constructor(id, o) { setTimeout(() => o.events.onStateChange({ data: 1 }), 0); }
          getCurrentTime() { return 100; } getDuration() { return 200; }
          seekTo() {} playVideo() {} pauseVideo() {} destroy() {}
        } };
        window.onYouTubeIframeAPIReady();` }));
    await page.route(`**/api/posts/${post.id}`, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ post }) }));
    await gotoFeed(page);
    await feedCard(page, post);
    // The card's share button sits inside its <article> in the #post-… wrapper;
    // the pickup's sits inside the pickup <article> (the one with the avatar row).
    const pickupArticle = page.locator('xpath=//article[div/div[1][@aria-hidden="true"]]');
    const play = pickupArticle.getByRole("button", { name: /再生/ });
    await play.waitFor({ state: "visible", timeout: 30_000 });
    await play.evaluate((el) => el.click());
    const buttons = [
      page.locator(`#post-${post.id} article`).getByRole("button", { name: "シェア" }),
      pickupArticle.getByRole("button", { name: "シェア" }),
    ];
    for (const [i, button] of buttons.entries()) {
      await button.waitFor({ state: "visible", timeout: 30_000 });
      await button.evaluate((el) => el.click());
      const shared = await page.evaluate(() => window.__shared);
      assertEqual(shared.length, i + 1, `S-${i + 1}: navigator.share call count`);
      assertEqual(shared[i].text, "#空耳", `S-${i + 1}: share text`);
      assert(shared[i].url.endsWith(`/share/${post.id}`), `S-${i + 1}: share url ${shared[i].url}`);
    }
    });
    passed.push("S-1", "S-2");
  }

  console.log(`PostCard DOM check passed (${passed.join(", ")}); D-9 error-free in every scenario`);
} finally {
  if (browser) await browser.close();
  preview.kill("SIGTERM");
}
