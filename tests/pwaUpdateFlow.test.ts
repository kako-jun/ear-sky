import { describe, expect, it } from "vitest";
import { runUpdateFlow } from "../src/lib/pwaUpdateFlow";
import { DEFER_CHECK_INTERVAL_MS, FALLBACK_RELOAD_MS, OVERLAY_DELAY_MS } from "../src/lib/pwaUpdate";

function setup(initialBusy = false) {
  let now = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const log = { overlay: 0, hide: 0, skip: 0, reload: 0 };
  let busy = initialBusy;
  let cc: () => void = () => {};
  runUpdateFlow({
    getActiveElement: () => ({ tagName: busy ? "INPUT" : "BODY", isContentEditable: false }) as unknown as Element,
    showOverlay: () => log.overlay++,
    hideOverlay: () => log.hide++,
    sendSkipWaiting: () => log.skip++,
    reload: () => log.reload++,
    onControllerChange: (cb) => (cc = cb),
    setTimeout: (fn, ms) => timers.push({ at: now + ms, fn }),
  });
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > end) break;
      timers.shift();
      now = t.at;
      t.fn();
    }
    now = end;
  };
  return { log, advance, setBusy: (b: boolean) => (busy = b), fireControllerChange: () => cc() };
}

describe("runUpdateFlow", () => {
  it("idle: overlay -> skipWaiting once -> reload once", () => {
    const s = setup();
    s.advance(OVERLAY_DELAY_MS);
    expect(s.log.skip).toBe(1);
    s.advance(FALLBACK_RELOAD_MS);
    expect(s.log.reload).toBe(1);
    s.advance(60_000);
    expect(s.log.skip).toBe(1);
    expect(s.log.reload).toBe(1);
  });
  it("re-defers before skipWaiting when typing resumes after the overlay", () => {
    const s = setup();
    s.setBusy(true);
    s.advance(OVERLAY_DELAY_MS);
    expect(s.log.skip).toBe(0);
    expect(s.log.hide).toBe(1);
    s.setBusy(false);
    s.advance(DEFER_CHECK_INTERVAL_MS);
    expect(s.log.skip).toBe(1);
  });
  it("re-defers before reload without re-sending skipWaiting", () => {
    const s = setup();
    s.advance(OVERLAY_DELAY_MS);
    s.setBusy(true);
    s.advance(FALLBACK_RELOAD_MS);
    expect(s.log.reload).toBe(0);
    expect(s.log.skip).toBe(1);
    s.setBusy(false);
    s.advance(DEFER_CHECK_INTERVAL_MS);
    expect(s.log.reload).toBe(1);
    expect(s.log.skip).toBe(1);
  });
  it("controllerchange and fallback timer reload only once", () => {
    const s = setup();
    s.advance(OVERLAY_DELAY_MS);
    s.fireControllerChange();
    s.advance(FALLBACK_RELOAD_MS + 10_000);
    expect(s.log.reload).toBe(1);
  });
  it("forces progress after max defer even if still typing", () => {
    const s = setup(true);
    s.advance(70_000);
    expect(s.log.skip).toBe(1);
    expect(s.log.reload).toBe(1);
  });
  it("controllerchange during the overlay grace does not reload early", () => {
    const s = setup();
    s.advance(OVERLAY_DELAY_MS - 100);
    s.fireControllerChange();
    expect(s.log.reload).toBe(0);
    s.advance(100 + FALLBACK_RELOAD_MS);
    expect(s.log.reload).toBe(1);
    expect(s.log.skip).toBe(1);
  });
  it("updatefound first: controllerchange within grace is ignored; fallback reloads exactly once without re-sending skipWaiting", () => {
    const s = setup();
    s.advance(OVERLAY_DELAY_MS - 1); // 猶予内
    s.fireControllerChange();
    expect(s.log.reload).toBe(0);
    expect(s.log.skip).toBe(0);
    s.advance(1); // 猶予終了 -> skipWaiting 送信
    expect(s.log.skip).toBe(1);
    expect(s.log.reload).toBe(0);
    s.advance(FALLBACK_RELOAD_MS - 1);
    expect(s.log.reload).toBe(0);
    s.advance(1); // fallback で reload
    expect(s.log.reload).toBe(1);
    s.advance(60_000);
    expect(s.log.reload).toBe(1);
    expect(s.log.skip).toBe(1);
  });
  it("double defer chains (fallback + controllerchange) do not shorten the max defer", () => {
    const s = setup();
    s.advance(OVERLAY_DELAY_MS);
    s.setBusy(true);
    s.advance(FALLBACK_RELOAD_MS); // fallback attemptReload -> defers
    s.fireControllerChange(); // second caller while chain pending
    s.fireControllerChange();
    // 60s 上限までは reload されない（二重加算なら 30s 付近で進んでしまう）
    s.advance(50_000);
    expect(s.log.reload).toBe(0);
    s.advance(15_000);
    expect(s.log.reload).toBe(1);
  });
});
