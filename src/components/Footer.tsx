import { useI18n } from "@/i18n";
import { Heart, ExternalLink } from "lucide-react";
import WaveformDivider from "@/components/motifs/WaveformDivider";
import { useFocusActive } from "@/lib/playbackFocus";

export default function Footer() {
  const t = useI18n();
  // Playback focus (#24): the footer chrome recedes while a post plays.
  const focusActive = useFocusActive();

  // No padding below the bottom row (kako, 2027-01-02): the page ends at
  // the counter/version line, so the footer gets top padding only.
  return (
    <footer className={`text-center text-xs text-white/30 pt-12 px-4 space-y-4 focus-dim${focusActive ? " is-dimmed" : ""}`}>
      {/* Waveform divider (sound motif, Issue #24) — quiet/static */}
      <WaveformDivider className="mx-auto block w-full max-w-xs h-3 mb-6" />

      <p className="leading-relaxed text-white/30">
        {t.footer.disclaimer}<br />
        {t.footer.noHosting}
      </p>

      {/* QR code — no background/plate behind it (kako, 2026-12-31).
          Original light-on-dark filter look, lifted slightly (opacity
          40→60, brightness 1.25) so the code reads a bit brighter and
          stands out a little more (#24). */}
      <div className="pt-2">
        <img
          src="/qr.webp"
          alt="Scan to visit Ear in the Sky Diamond"
          width={96}
          height={96}
          className="mx-auto opacity-60 brightness-125 invert sepia saturate-[5] hue-rotate-[170deg]"
        />
      </div>

      {/* Author & links */}
      <div className="flex items-center justify-center gap-4 text-white/30 pt-2">
        <span>
          {t.footer.madeBy}{" "}
          <a
            href="https://llll-ll.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-neon-blue/60 hover:text-neon-blue transition-colors"
          >
            kako-jun
          </a>
        </span>
        <a
          href="https://github.com/kako-jun/ear-sky"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-white/50 transition-colors flex items-center gap-0.5"
        >
          GitHub <ExternalLink size={10} />
        </a>
      </div>

      {/* Sponsor */}
      <a
        href="https://github.com/sponsors/kako-jun"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full
                   border border-neon-pink/30 text-neon-pink/60
                   hover:border-neon-pink/50 hover:text-neon-pink hover:bg-neon-pink/5
                   transition-all text-xs"
      >
        <Heart size={12} />
        Sponsor
      </a>

      {/* Bottom row (family convention, #24): one small line in the content
          column — counter LEFT, version RIGHT. The counter unit is
          intentional radio/listener imagery; do not change the wording. */}
      <div className="max-w-lg md:max-w-xl lg:max-w-2xl mx-auto w-full flex items-center justify-between text-white/25 pt-2">
        <span>
          {t.footer.visitsPrefix}
          {/* @ts-expect-error nostalgic-counter is a Web Component */}
          <nostalgic-counter id="ear-sky-eaae1797" type="total" format="text" style={{ fontFamily: "inherit" }} />
          {t.footer.visitsSuffix}
        </span>
        <span>v{__BUILD_DATE__}</span>
      </div>
    </footer>
  );
}
