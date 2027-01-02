import { useState, useEffect, useRef, useCallback } from "react";
import { useI18n, useI18nState } from "@/i18n";
import { Globe } from "lucide-react";
import WaveformDivider from "@/components/motifs/WaveformDivider";

// The fold must START after only a little scroll: with the old 80px
// threshold the "jump to new posts" smooth scroll was already well
// underway — its target sliding under the still-expanded header —
// before the fold even began (kako, 2027-01-02: 「スクロール量が十分で
// 重なってるのにまだ折りたたみ開始してない」). 32px is crossed within
// the first frames of any deliberate scroll, and the 32/12 gap keeps
// enough hysteresis to avoid flapping at the boundary.
const SHRINK_AT = 32;
const EXPAND_AT = 12;
// How long a requestShrink() call suppresses a scroll-driven expand.
// A programmatic smooth scroll needs a few frames before scrollY
// crosses SHRINK_AT; without this guard the scroll event fired at the
// still-at-top position would instantly undo the requested fold.
const FORCE_SHRINK_MS = 600;

export function useShrunk() {
  const [shrunk, setShrunk] = useState(false);
  const forcedAtRef = useRef(0);
  const forceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Start the fold NOW, at the caller's tap, instead of waiting for
  // the scroll it is about to trigger to cross the threshold and work
  // its way through a React re-render. Used by the "jump to new posts"
  // actions so the 300ms fold runs concurrently with the smooth
  // scroll and is done before the target arrives.
  const requestShrink = useCallback(() => {
    forcedAtRef.current = Date.now();
    setShrunk(true);
    // The scroll handler's guard (below) is only re-evaluated when a
    // scroll event fires. If the requested scroll never materialises
    // (target already in place, page too short to scroll) no event
    // ever comes — so re-check on a timer and hand the state back to
    // the scroll position when the guard window lapses.
    if (forceTimerRef.current) clearTimeout(forceTimerRef.current);
    forceTimerRef.current = setTimeout(() => {
      if (window.scrollY <= EXPAND_AT) setShrunk(false);
    }, FORCE_SHRINK_MS);
  }, []);

  useEffect(() => {
    // Evaluate once on mount too: a scroll-restored load should start
    // in the state its scroll position dictates, not wait for the
    // first scroll event.
    setShrunk(window.scrollY > SHRINK_AT);
    const onScroll = () =>
      setShrunk((prev) => {
        if (!prev) return window.scrollY > SHRINK_AT;
        if (window.scrollY > EXPAND_AT) return true;
        // At/near the top: expand again — unless a requestShrink()
        // just fired and its smooth scroll hasn't carried the page
        // past the threshold yet.
        return Date.now() - forcedAtRef.current < FORCE_SHRINK_MS;
      });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (forceTimerRef.current) clearTimeout(forceTimerRef.current);
    };
  }, []);
  return { shrunk, requestShrink };
}

/**
 * Shrink/expand motion (Issue #24): every moving part shares one duration
 * (300ms) and one ease (--ease-premium), so the bar changes as a single
 * gesture instead of the old instant swaps with only the background
 * fading behind them. The logo lockup crossfades + scales between the
 * neon sign large (expanded) and the same sign small (shrunk) while its
 * height collapses via the grid-rows technique; the alias/subtitle block
 * folds the same way with opacity + translate. Both lockup layers stay
 * mounted — the single <h1> lives in the expanded layer and its img alt
 * carries the site name in both states (the shrunk sign is a visual
 * echo, aria-hidden). prefers-reduced-motion collapses all of this to
 * an instant switch via the global block in index.css.
 */
export default function Header({ shrunk }: { shrunk: boolean }) {
  const t = useI18n();
  const { locale, setLocale, availableLocales } = useI18nState();
  const cycleLocale = () => {
    const idx = availableLocales.findIndex((l) => l.code === locale);
    const next = availableLocales[(idx + 1) % availableLocales.length];
    setLocale(next.code);
  };

  return (
    <header
      className={`text-center px-4 relative transition-[padding] duration-300 ease-premium ${shrunk ? "pt-2 pb-1" : "pt-8 pb-4"}`}
    >
      {/* Language toggle — top right */}
      <button
        onClick={cycleLocale}
        className={`absolute right-3 flex items-center gap-1 px-2 py-1 rounded
                   text-xs text-white/40 hover:text-white/70 hover:bg-white/5
                   transition-[top,transform,scale] duration-300 ease-premium active:scale-[0.97]
                   focus-visible:outline-2 focus-visible:outline-neon-blue
                   ${shrunk ? "top-1.5" : "top-3"}`}
        aria-label="Switch language"
      >
        <Globe size={14} />
        <span className="font-bold">{locale.toUpperCase()}</span>
      </button>

      {/* Subtle neon glow behind title */}
      <div
        className={`absolute top-4 left-1/2 -translate-x-1/2 w-64 h-16 rounded-full blur-3xl pointer-events-none
          transition-opacity duration-300 ease-premium
          ${shrunk ? "opacity-0" : "opacity-20"}`}
        style={{ background: "radial-gradient(ellipse, #ff2d78 0%, transparent 70%)" }}
        aria-hidden="true"
      />

      <button
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className={`inline-block max-w-full min-w-0 cursor-pointer
                   hover:opacity-80
                   transition-[margin,opacity,transform,scale] duration-300 ease-premium active:scale-[0.99]
                   focus-visible:outline-2 focus-visible:outline-neon-blue focus-visible:outline-offset-2
                   ${shrunk ? "mb-0" : "mb-2"}`}
      >
        <span className="grid">
          {/* Expanded lockup: neon-sign logo (Issue #24, kako's pick:
              full-name cursive sign). The asset's dark background is
              baked into an alpha channel (luminance-keyed), so the sign
              sits directly on the header's night background with no
              visible box edge on any backdrop. The img alt carries the
              site name as the h1's text. */}
          <span
            className={`col-start-1 row-start-1 grid transition-all duration-300 ease-premium ${
              shrunk
                ? "grid-rows-[0fr] opacity-0 scale-95"
                : "grid-rows-[1fr] opacity-100 scale-100"
            }`}
          >
            <span className="block min-h-0 overflow-hidden">
              <h1 className="min-w-0 leading-none">
                <img
                  src="/logo-neon.webp"
                  alt="Ear in the Sky Diamond"
                  width={720}
                  height={410}
                  className="h-24 sm:h-32 w-auto max-w-full"
                />
              </h1>
            </span>
          </span>

          {/* Shrunk lockup: the SAME neon sign, small. The previous
              icon + bold-text row was the pre-sign design, so on a real
              device the shrunk header read as "the old header" (kako,
              2027-01-01). At this size the sign works as a brand mark
              rather than body text; the h1 above still provides the
              accessible name. */}
          <span
            className={`col-start-1 row-start-1 grid transition-all duration-300 ease-premium ${
              shrunk
                ? "grid-rows-[1fr] opacity-100 scale-100"
                : "grid-rows-[0fr] opacity-0 scale-95"
            }`}
          >
            <span className="flex min-h-0 items-center justify-center overflow-hidden">
              <img
                src="/logo-neon.webp"
                alt=""
                width={720}
                height={410}
                className="h-11 w-auto max-w-full"
                aria-hidden="true"
              />
            </span>
          </span>
        </span>
      </button>

      {/* Alias, subtitle, decorative line — folds away when shrunk */}
      <div
        className={`grid transition-all duration-300 ease-premium ${
          shrunk
            ? "grid-rows-[0fr] opacity-0 -translate-y-1"
            : "grid-rows-[1fr] opacity-100 translate-y-0"
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          {t.header.alias && (
            <div className="flex items-center justify-center gap-3 mt-1">
              <div className="w-12 h-px bg-gradient-to-l from-white/30 to-transparent" aria-hidden="true" />
              <p className="text-xs text-white/40 tracking-widest">{t.header.alias}</p>
              <div className="w-12 h-px bg-gradient-to-r from-white/30 to-transparent" aria-hidden="true" />
            </div>
          )}
          <p className="text-sm text-white/50 mt-3">
            {t.header.subtitle}
          </p>

          {/* Decorative waveform line (sound motif, Issue #24) */}
          <WaveformDivider className="mt-4 mx-auto block w-full max-w-xs h-3" />
        </div>
      </div>
    </header>
  );
}
