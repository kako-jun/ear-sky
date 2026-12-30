import { useId } from "react";

/**
 * Build an SVG path for a thin sine-like waveform running left to right.
 * Each `segment`-wide quadratic hump alternates above/below the centre line
 * (the first hump uses `q`, the rest reflect it with `t`), so the wave stays
 * symmetric around the vertical centre of the viewBox.
 */
export function waveformPath(
  width = 288,
  height = 14,
  segment = 24,
  amplitude = 5,
): string {
  const cy = height / 2;
  const halfCycles = Math.max(1, Math.round(width / segment));
  const seg = width / halfCycles;
  let d = `M 0 ${cy} q ${seg / 2} ${-2 * amplitude} ${seg} 0`;
  for (let i = 1; i < halfCycles; i++) {
    d += ` t ${seg} 0`;
  }
  return d;
}

/**
 * Quiet, static waveform hairline in neon pink → cyan.
 * Replaces the plain gradient dividers (header, feed, footer) so the
 * "sound flowing through neon" motif is present without any motion.
 */
export default function WaveformDivider({ className = "" }: { className?: string }) {
  const gradientId = `wave-grad-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  return (
    <svg
      viewBox="0 0 288 14"
      preserveAspectRatio="none"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#ff2d78" stopOpacity="0" />
          <stop offset="22%" stopColor="#ff2d78" stopOpacity="0.65" />
          <stop offset="50%" stopColor="#00d4ff" stopOpacity="0.65" />
          <stop offset="78%" stopColor="#ff2d78" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#ff2d78" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d={waveformPath()}
        fill="none"
        stroke={`url(#${gradientId})`}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
