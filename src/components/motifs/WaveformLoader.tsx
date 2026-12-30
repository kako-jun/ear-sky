/**
 * Waveform loading indicator: five bars undulating like an audio
 * waveform, replacing the generic spinner inside VideoSegment so even
 * "loading" stays inside the sound motif language.
 * Animation lives in index.css (.wave-loader-bar); prefers-reduced-motion
 * freezes the bars (static).
 */

const BARS = [
  { height: 10, color: "bg-neon-pink", delay: "0s" },
  { height: 18, color: "bg-neon-blue", delay: "0.12s" },
  { height: 26, color: "bg-neon-yellow", delay: "0.24s" },
  { height: 18, color: "bg-neon-blue", delay: "0.36s" },
  { height: 10, color: "bg-neon-pink", delay: "0.48s" },
] as const;

export default function WaveformLoader({ className = "" }: { className?: string }) {
  return (
    <span className={`flex items-center gap-[3px] h-7 ${className}`} aria-hidden="true">
      {BARS.map((bar, i) => (
        <span
          key={i}
          className={`wave-loader-bar w-[3px] rounded-full ${bar.color}`}
          style={{ height: bar.height, animationDelay: bar.delay }}
        />
      ))}
    </span>
  );
}
