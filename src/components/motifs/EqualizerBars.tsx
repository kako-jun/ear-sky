/**
 * Small equalizer bars shown only while a post is actually playing.
 * This is the single moving motif allowed on a list screen.
 * Animation lives in index.css (.eq-bar); prefers-reduced-motion
 * freezes the bars at full height (static).
 */

const BARS = [
  { height: 9, color: "bg-neon-pink", duration: "0.7s", delay: "0s" },
  { height: 14, color: "bg-neon-blue", duration: "0.9s", delay: "0.15s" },
  { height: 7, color: "bg-neon-yellow", duration: "0.6s", delay: "0.3s" },
  { height: 12, color: "bg-neon-pink", duration: "0.8s", delay: "0.45s" },
] as const;

export default function EqualizerBars({ className = "" }: { className?: string }) {
  return (
    <span className={`flex items-end gap-[2px] h-4 ${className}`} aria-hidden="true">
      {BARS.map((bar, i) => (
        <span
          key={i}
          className={`eq-bar w-[3px] rounded-full ${bar.color}`}
          style={{
            height: bar.height,
            animationDuration: bar.duration,
            animationDelay: bar.delay,
          }}
        />
      ))}
    </span>
  );
}
