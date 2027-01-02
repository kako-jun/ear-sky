import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";

// Regression check for Issue #24 (2027-01-02): the "jump to new posts"
// landing. Kako's field report: the header fold hadn't even STARTED
// by the time the jump target slid underneath it, and the heading
// stayed overlapped. Three mechanisms are pinned down here:
//   1. The fold must start promptly at the jump tap (requestShrink),
//      not only after scrollY crosses a threshold + a React re-render.
//   2. The landing margin must be the header's REAL shrunk height
//      (--header-h-shrunk, measured from the shrunk-chrome clone),
//      not a hard-coded offset (the old scroll-mt-24 = 96px < the
//      actual 120px shrunk header guaranteed an overlap).
//   3. A Toast appearing/disappearing must not shift the landed
//      heading (the Toast used to be demoted to in-flow by the
//      .bar-bg > * rule and pushed content by its 46px height).

const port = 4176; // distinct from the other checks (4173/4174/4175)
const baseUrl = `http://127.0.0.1:${port}/`;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(process) {
  const deadline = Date.now() + 15_000;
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

const viteEntry = new URL("../node_modules/vite/bin/vite.js", import.meta.url).pathname;
const preview = spawn(
  process.execPath,
  [viteEntry, "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  { stdio: "inherit" },
);

let browser;
try {
  await waitForServer(preview);
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.goto(baseUrl, { waitUntil: "networkidle" });
  await wait(600);

  const failures = [];

  const expanded = await page.evaluate(() => {
    const header = document.querySelector(".fixed-header");
    return {
      headerH: Math.round(header.getBoundingClientRect().height),
      varShrunk: getComputedStyle(document.documentElement).getPropertyValue("--header-h-shrunk").trim(),
      toastPresent: !!document.querySelector('[role="alert"]'),
    };
  });
  if (expanded.headerH < 200) {
    failures.push(`expected expanded header > 200px at top, got ${expanded.headerH}px`);
  }
  if (!expanded.varShrunk || !Number.isFinite(parseFloat(expanded.varShrunk))) {
    failures.push(`--header-h-shrunk was not published by the measurement clone (got "${expanded.varShrunk}")`);
  }
  if (expanded.toastPresent) {
    const toastPos = await page.evaluate(() =>
      getComputedStyle(document.querySelector('[role="alert"]')).position,
    );
    if (toastPos !== "fixed") {
      failures.push(`toast computed position is "${toastPos}", expected "fixed" (the .bar-bg > * rule must not demote .fixed elements)`);
    }
  } else {
    console.log("check-header-jump: note — no toast present at snapshot; toast position/shift assertions run in observe-only mode");
  }

  // Record header height every frame from the moment of the click.
  // The fold baseline is the expanded height measured BEFORE the
  // click (above), not the first recorded frame — a frame could
  // already land after React has begun the fold.
  await page.evaluate((expandedH) => {
    window.__jumpRec = [];
    window.__jumpT0 = performance.now();
    window.__jumpExpandedH = expandedH;
    const header = document.querySelector(".fixed-header");
    const step = () => {
      window.__jumpRec.push({
        t: Math.round(performance.now() - window.__jumpT0),
        hh: Math.round(header.getBoundingClientRect().height),
      });
      if (performance.now() - window.__jumpT0 < 3000) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, expanded.headerH);
  // The jump button lives in the first row inside <main> on the feed
  // tab (the "flex justify-end" row above PickupCorner).
  const jumpClicked = await page.evaluate(() => {
    const btn = document.querySelector("main > div:first-child button") ?? document.querySelector("main button");
    if (!btn) return false;
    btn.click();
    return true;
  });
  if (!jumpClicked) {
    failures.push("jump button not found in <main>");
  }

  // Wait for the smooth scroll to settle (scrollY stable for 600ms).
  let lastY = -1;
  let stableSince = Date.now();
  const settleDeadline = Date.now() + 10_000;
  while (Date.now() < settleDeadline) {
    const y = await page.evaluate(() => window.scrollY);
    if (y !== lastY) {
      lastY = y;
      stableSince = Date.now();
    } else if (Date.now() - stableSince > 600) {
      break;
    }
    await wait(100);
  }

  const landed = await page.evaluate(() => {
    const header = document.querySelector(".fixed-header");
    const target = document.getElementById("new-posts");
    const hr = header.getBoundingClientRect();
    const tr = target.getBoundingClientRect();
    const rec = window.__jumpRec;
    const expandedH = window.__jumpExpandedH ?? 0;
    const foldStart = rec.find((r) => r.hh < expandedH - 2);
    return {
      headerH: Math.round(hr.height),
      gap: Math.round(tr.top - hr.bottom),
      foldStartMs: foldStart ? foldStart.t : null,
      varShrunk: getComputedStyle(document.documentElement).getPropertyValue("--header-h-shrunk").trim(),
    };
  });

  if (landed.foldStartMs === null) {
    failures.push("header never started folding after the jump click");
  } else if (landed.foldStartMs > 250) {
    failures.push(`fold started ${landed.foldStartMs}ms after the jump click (must start promptly, <= 250ms)`);
  }
  const varPx = parseFloat(landed.varShrunk);
  if (!Number.isFinite(varPx) || Math.abs(varPx - landed.headerH) > 2) {
    failures.push(`--header-h-shrunk (${landed.varShrunk}) does not match the real shrunk header height (${landed.headerH}px)`);
  }
  if (landed.gap < 0) {
    failures.push(`new-posts heading landed ${-landed.gap}px UNDER the shrunk header`);
  } else if (landed.gap > 40) {
    failures.push(`new-posts heading landed with an excessive ${landed.gap}px gap below the header`);
  }

  // If a toast was on screen, it auto-dismisses after ~3.3s; the
  // landed heading must not move when it goes away (it used to be
  // pushed up 46px into the header).
  if (expanded.toastPresent) {
    await wait(4000);
    const afterToast = await page.evaluate(() => {
      const header = document.querySelector(".fixed-header");
      const target = document.getElementById("new-posts");
      return Math.round(target.getBoundingClientRect().top - header.getBoundingClientRect().bottom);
    });
    if (afterToast < 0) {
      failures.push(`after the toast dismissed, the heading sits ${-afterToast}px under the header (toast shifted the landing)`);
    }
  }

  if (failures.length > 0) {
    console.error("check-header-jump: FAILED");
    for (const f of failures) console.error(`  - ${f}`);
    process.exitCode = 1;
  } else {
    console.log(
      `check-header-jump: OK (fold started ${landed.foldStartMs}ms after click, landed gap ${landed.gap}px, --header-h-shrunk ${landed.varShrunk} = real shrunk height ${landed.headerH}px)`,
    );
  }
} finally {
  if (browser) await browser.close();
  preview.kill();
}
