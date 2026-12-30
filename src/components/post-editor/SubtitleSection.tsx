import { useState } from "react";
import { Play, Plus, Repeat, X, ZoomIn, ZoomOut } from "lucide-react";
import type { useI18n } from "@/i18n";
import DualRangeSlider from "@/components/DualRangeSlider";
import { formatTimePrecise } from "@/lib/video";
import { capturePlayhead, resolveDuration, zoomWindow } from "@/lib/cueTiming";
import type { CueInput } from "./types";
import { ClearableInput, OptionalLabel, SectionHeader, fieldId } from "./FormPrimitives";

interface SubtitleSectionProps {
  t: ReturnType<typeof useI18n>;
  cues: CueInput[];
  maxCues: number;
  /** Real duration reported by the preview player, when available (P5). */
  reportedDuration?: number | null;
  /** Live preview playhead in seconds (P1). */
  currentTime: number;
  /** True when the preview player can change playback rate (YouTube). */
  supportsRate: boolean;
  loop: boolean;
  slowPlayback: boolean;
  onLoopChange: (loop: boolean) => void;
  onSlowPlaybackChange: (slow: boolean) => void;
  onSeek: (sec: number) => void;
  onPlayCue: (cue: CueInput, index: number) => void;
  onStep: (delta: number) => void;
  onUpdateCue: (index: number, patch: Partial<CueInput>) => void;
  onAddCue: () => void;
  onRemoveCue: (index: number) => void;
}

const btnClass =
  "min-h-[36px] px-2.5 py-1.5 rounded-lg border border-white/15 text-xs text-white/60 " +
  "hover:border-white/30 hover:text-white/85 transition-colors flex items-center gap-1 " +
  "focus-visible:outline-2 focus-visible:outline-neon-blue";
const btnActiveClass =
  "min-h-[36px] px-2.5 py-1.5 rounded-lg border border-neon-blue/60 bg-neon-blue/10 text-xs text-white/90 " +
  "transition-colors flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-neon-blue";

export function SubtitleSection({
  t,
  cues,
  maxCues,
  reportedDuration,
  currentTime,
  supportsRate,
  loop,
  slowPlayback,
  onLoopChange,
  onSlowPlaybackChange,
  onSeek,
  onPlayCue,
  onStep,
  onUpdateCue,
  onAddCue,
  onRemoveCue,
}: SubtitleSectionProps) {
  const [zoomedCueId, setZoomedCueId] = useState<string | null>(null);
  const lastCueEnd = cues.length > 0 ? cues[cues.length - 1].endSec : 0;
  const duration = resolveDuration(reportedDuration ?? null, lastCueEnd);
  const sliderMax = duration;

  return (
    <>
      <SectionHeader text={t.editor.sectionSubtitle} />
      <p className="text-xs text-white/30 -mt-2 mb-3">{t.editor.cueHint}</p>

      {cues.map((cue, index) => {
        const zoomed = zoomedCueId === cue.id;
        const range = zoomed
          ? zoomWindow(cue, index === 0 ? 0 : cues[0].startSec, sliderMax)
          : { min: index === 0 ? 0 : cues[0].startSec, max: sliderMax };
        const capture = (edge: "start" | "end") => {
          const patch = capturePlayhead(
            cue,
            currentTime,
            edge,
            { min: range.min, max: range.max },
            { prevStartSec: index > 0 ? cues[index - 1].startSec : undefined },
          );
          if (patch) onUpdateCue(index, patch);
        };
        return (
        <div key={cue.id} className="space-y-3 p-3 rounded-lg border border-white/10 bg-white/[0.02]">
          <div className="flex items-center justify-between">
            <span className="text-xs text-white/40">
              {t.editor.cueLabel} {cues.length > 1 ? index + 1 : ""}
            </span>
            {cues.length > 1 && (
              <button
                onClick={() => onRemoveCue(index)}
                className="text-xs text-white/30 hover:text-red-400 flex items-center gap-0.5
                           min-w-[44px] min-h-[44px] justify-center
                           focus-visible:outline-2 focus-visible:outline-neon-blue"
                aria-label={t.editor.removeCue}
              >
                <X size={12} />
                {t.editor.removeCue}
              </button>
            )}
          </div>

          {/* Preview controls — identical shape on every platform (P1/P4/P6).
              The last slot is 0.5x rate on YouTube and ±0.1s frame-step on
              SoundCloud/Niconico: the capability difference is absorbed
              inside the same slot, never a platform-specific panel. */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button type="button" className={btnClass} onClick={() => onPlayCue(cue, index)}>
              <Play size={12} />
              {t.editor.playCue}
            </button>
            <button
              type="button"
              className={loop ? btnActiveClass : btnClass}
              aria-pressed={loop}
              onClick={() => onLoopChange(!loop)}
            >
              <Repeat size={12} />
              {t.editor.loop}
            </button>
            <span className="text-xs text-white/50 tabular-nums font-mono" aria-live="off">
              {t.editor.currentPosition} {formatTimePrecise(currentTime)}
            </span>
            {supportsRate ? (
              <button
                type="button"
                className={slowPlayback ? btnActiveClass : btnClass}
                aria-pressed={slowPlayback}
                onClick={() => onSlowPlaybackChange(!slowPlayback)}
              >
                {t.editor.slowPlayback}
              </button>
            ) : (
              <>
                <button type="button" className={btnClass} aria-label={t.editor.stepBack} onClick={() => onStep(-0.1)}>
                  −0.1s
                </button>
                <button type="button" className={btnClass} aria-label={t.editor.stepForward} onClick={() => onStep(0.1)}>
                  +0.1s
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <button type="button" className={btnClass} onClick={() => capture("start")}>
              {t.editor.setStartToCurrent}
            </button>
            <button type="button" className={btnClass} onClick={() => capture("end")}>
              {t.editor.setEndToCurrent}
            </button>
            <button
              type="button"
              className={zoomed ? btnActiveClass : btnClass}
              aria-pressed={zoomed}
              onClick={() => setZoomedCueId(zoomed ? null : cue.id)}
            >
              {zoomed ? <ZoomOut size={12} /> : <ZoomIn size={12} />}
              {zoomed ? t.editor.showFullRange : t.editor.zoomToCue}
            </button>
          </div>

          <DualRangeSlider
            min={range.min}
            max={range.max}
            startVal={cue.startSec}
            endVal={cue.endSec}
            onStartChange={(value) => onUpdateCue(index, { startSec: value })}
            onEndChange={(value) => onUpdateCue(index, { endSec: value })}
            onSeek={onSeek}
            onSeekEnd={onSeek}
          />

          <div className="space-y-1">
            <label htmlFor={fieldId(`misheard-${index}`)} className="block text-sm text-white/60">{t.editor.misheardLabel}</label>
            <ClearableInput
              id={fieldId(`misheard-${index}`)}
              type="text"
              value={cue.text}
              onChange={(event) => onUpdateCue(index, { text: event.target.value })}
              maxLength={30}
              placeholder={t.editor.misheardPlaceholder}
              className="w-full bg-black/30 border border-white/20 rounded-lg px-3 py-2.5 text-white text-lg
                         placeholder:text-white/30 focus:border-neon-pink/50 focus-visible:outline-2 focus-visible:outline-neon-blue"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor={fieldId(`original-${index}`)} className="block text-sm text-white/60">
              {t.editor.originalLabel}
              <OptionalLabel text={t.editor.optional} />
            </label>
            <ClearableInput
              id={fieldId(`original-${index}`)}
              type="text"
              value={cue.originalText}
              onChange={(event) => onUpdateCue(index, { originalText: event.target.value })}
              placeholder=""
              className="w-full bg-black/30 border border-white/20 rounded-lg px-3 py-2.5 text-white
                         placeholder:text-white/30 focus:border-neon-blue/50 focus-visible:outline-2 focus-visible:outline-neon-blue"
            />
          </div>
        </div>
        );
      })}

      {cues.length < maxCues && (
        <button
          onClick={onAddCue}
          className="w-full py-2.5 rounded-lg border border-dashed border-white/15 text-white/40
                     hover:border-white/30 hover:text-white/60 transition-all flex items-center justify-center gap-1.5
                     focus-visible:outline-2 focus-visible:outline-neon-blue"
        >
          <Plus size={14} />
          {t.editor.addCue}
        </button>
      )}
    </>
  );
}
