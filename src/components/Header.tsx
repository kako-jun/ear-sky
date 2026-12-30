import { useState, useEffect } from "react";
import { useI18n, useI18nState } from "@/i18n";
import { Globe } from "lucide-react";
import WaveformDivider from "@/components/motifs/WaveformDivider";

const SHRINK_AT = 80;
const EXPAND_AT = 40;

export function useShrunk() {
  const [shrunk, setShrunk] = useState(false);
  useEffect(() => {
    const onScroll = () =>
      setShrunk((prev) =>
        prev ? window.scrollY > EXPAND_AT : window.scrollY > SHRINK_AT,
      );
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return shrunk;
}

/**
 * Shrink/expand motion (Issue #24): every moving part shares one duration
 * (300ms) and one ease (--ease-premium), so the bar changes as a single
 * gesture instead of the old instant swaps with only the background
 * fading behind them. The logo lockup crossfades + scales between the
 * neon sign (expanded) and the compact icon+text row (shrunk) while its
 * height collapses via the grid-rows technique; the alias/subtitle block
 * folds the same way with opacity + translate. Both lockup layers stay
 * mounted — the single <h1> lives in the sign layer and its img alt
 * carries the site name in both states (the compact text is a visual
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

          {/* Shrunk lockup: icon + compact text (the sign image is
              illegible at 24px). Visual echo only — the h1 above still
              provides the accessible name. */}
          <span
            className={`col-start-1 row-start-1 grid transition-all duration-300 ease-premium ${
              shrunk
                ? "grid-rows-[1fr] opacity-100 scale-100"
                : "grid-rows-[0fr] opacity-0 scale-95"
            }`}
          >
            <span className="flex min-h-0 items-center justify-center gap-2 overflow-hidden">
              <img
                src="/icon-192.png"
                alt=""
                className="shrink-0 rounded-lg opacity-80 w-6 h-6"
                aria-hidden="true"
              />
              <span
                aria-hidden="true"
                className="min-w-0 font-bold neon-text tracking-wider leading-tight text-sm whitespace-nowrap"
              >
                Ear in the Sky Diamond
              </span>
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
