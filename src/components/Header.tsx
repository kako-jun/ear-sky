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
      className={`text-center px-4 relative ${shrunk ? "pt-2 pb-1" : "pt-8 pb-4"}`}
    >
      {/* Language toggle — top right */}
      <button
        onClick={cycleLocale}
        className={`absolute right-3 flex items-center gap-1 px-2 py-1 rounded
                   text-xs text-white/40 hover:text-white/70 hover:bg-white/5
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
          ${shrunk ? "opacity-0" : "opacity-20"}`}
        style={{ background: "radial-gradient(ellipse, #ff2d78 0%, transparent 70%)" }}
        aria-hidden="true"
      />

      <button
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className={`inline-flex max-w-full min-w-0 items-center justify-center cursor-pointer
                   hover:opacity-80
                   focus-visible:outline-2 focus-visible:outline-neon-blue focus-visible:outline-offset-2
                   ${shrunk ? "gap-2 mb-0" : "gap-2 sm:gap-3 mb-2"}`}
      >
        {shrunk ? (
          <>
            <img
              src="/icon-192.png"
              alt=""
              className="shrink-0 rounded-lg opacity-80 w-6 h-6"
              aria-hidden="true"
            />
            <h1 className="min-w-0 font-bold neon-text tracking-wider leading-tight text-sm">
              Ear in the Sky Diamond
            </h1>
          </>
        ) : (
          <h1 className="min-w-0 leading-none">
            {/* Neon-sign logo (Issue #24, kako's pick: full-name cursive sign).
                The asset's dark background is baked into an alpha channel
                (luminance-keyed), so the sign sits directly on the header's
                night background with no visible box edge on any backdrop.
                The img alt carries the site name as the h1's text. */}
            <img
              src="/logo-neon.webp"
              alt="Ear in the Sky Diamond"
              width={720}
              height={410}
              className="h-24 sm:h-32 w-auto max-w-full"
            />
          </h1>
        )}
      </button>

      {/* Alias, subtitle, decorative line — always rendered, clipped when shrunk */}
      <div className={shrunk ? "max-h-0 overflow-hidden" : ""}>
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
    </header>
  );
}
