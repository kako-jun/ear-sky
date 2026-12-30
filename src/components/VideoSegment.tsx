import { useState, useCallback, useRef, useEffect } from "react";
import { SubtitleCue } from "@/types";
import { formatTime, parseVideoUrl } from "@/lib/video";
import { rangeEndAction } from "@/lib/cueTiming";
import { useI18n } from "@/i18n";
import YouTubePlayer, { YouTubePlayerHandle, preloadYTApi } from "./YouTubePlayer";
import NiconicoPlayer, { NiconicoPlayerHandle } from "./NiconicoPlayer";
import SoundCloudPlayer, { SoundCloudPlayerHandle } from "./SoundCloudPlayer";
import Subtitle from "./Subtitle";
import { Play } from "lucide-react";
import WaveformLoader from "./motifs/WaveformLoader";
import EqualizerBars from "./motifs/EqualizerBars";

/** Imperative surface the cue editor uses to drive the preview player (#20). */
export interface PreviewPlayerControl {
  seekTo: (sec: number) => void;
  /** Play exactly [start, end]; at the end the preview pauses (or loops). */
  playRange: (start: number, end: number, cueIndex?: number) => void;
  pause: () => void;
  /** Pause, then step the playhead by delta seconds (frame-step, P6). */
  step: (delta: number) => void;
  /** YouTube only: 0.5x / 1x. Other platforms absorb the difference in step(). */
  setSlowPlayback: (slow: boolean) => void;
  supportsRate: boolean;
}

interface Props {
  videoUrl: string;
  startSec: number;
  endSec: number;
  cues: SubtitleCue[];
  autoExpand?: boolean;
  stoppable?: boolean;
  onCueReached?: () => void;
  onPlay?: () => void;
  /** Playback-focus wiring (#24): reports the live playing state so the
   *  surrounding UI can recede while this segment plays. Not passed in
   *  the editor preview. */
  onPlayingChange?: (playing: boolean) => void;
  /** Editor preview mode (#20): never collapse at segment end; expose control. */
  editorPreview?: boolean;
  previewControlRef?: React.MutableRefObject<PreviewPlayerControl | null>;
  onPreviewTimeChange?: (sec: number) => void;
  onPreviewDurationChange?: (sec: number) => void;
  loopPreview?: boolean;
}

/**
 * Shared video player + karaoke subtitle component.
 *
 * Platform-specific strategies:
 *
 * - YouTube: mount-on-click + autoplay:1. API script pre-loaded.
 * - SoundCloud: mount-on-click + auto_play=true.
 * - Niconico: pre-mount (IntersectionObserver) + jsapi postMessage.
 *   The iframe is pre-mounted so loadComplete arrives before the user clicks.
 *   The unified Play button overlays the pre-mounted iframe; clicking it sends
 *   `play` (inside the user-activation handler) via the jsapi handshake, and
 *   playerStatusChange(2) / playerMetadataChange drive the subtitle timeline.
 */
export default function VideoSegment({
  videoUrl,
  startSec,
  endSec,
  cues,
  autoExpand = false,
  stoppable = false,
  onCueReached,
  onPlay,
  onPlayingChange,
  editorPreview = false,
  previewControlRef,
  onPreviewTimeChange,
  onPreviewDurationChange,
  loopPreview = false,
}: Props) {
  const t = useI18n();
  const [currentTime, setCurrentTime] = useState(0);
  const [expanded, setExpanded] = useState(autoExpand);
  const [hasPlayed, setHasPlayed] = useState(false);
  // True only while actually playing (false when paused / ended). Used
  // solely for the EqualizerBars visibility — hasPlayed keeps its own
  // semantics for cues and the loading overlay.
  const [isPlaying, setIsPlaying] = useState(false);
  // Report the playing state for playback focus (#24). The callback is
  // kept in a ref so the unmount cleanup reports the final state without
  // re-subscribing on every render.
  const onPlayingChangeRef = useRef(onPlayingChange);
  onPlayingChangeRef.current = onPlayingChange;
  useEffect(() => {
    onPlayingChangeRef.current?.(isPlaying);
  }, [isPlaying]);
  useEffect(() => {
    return () => {
      onPlayingChangeRef.current?.(false);
    };
  }, []);
  const [nicoVisible, setNicoVisible] = useState(autoExpand);
  const [nicoReady, setNicoReady] = useState(false);
  const [nicoThumbnail, setNicoThumbnail] = useState<string | null>(null);
  const cueReachedRef = useRef(false);
  // onPlay (play-count reporting) must fire once per segment play-through,
  // not on every pause/resume: players re-fire onPlaying when resuming.
  // Reset in handleSegmentEnd so a fresh replay counts again.
  const playCountedRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const currentTimeRef = useRef(0);
  const activeRangeRef = useRef<{ start: number; end: number; cueIndex?: number } | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const slowRef = useRef(false);
  const endSecRef = useRef(endSec);
  endSecRef.current = endSec;
  const loopPreviewRef = useRef(loopPreview);
  loopPreviewRef.current = loopPreview;
  const editorPreviewRef = useRef(editorPreview);
  editorPreviewRef.current = editorPreview;

  const ytRef = useRef<YouTubePlayerHandle>(null);
  const nicoRef = useRef<NiconicoPlayerHandle>(null);
  const scRef = useRef<SoundCloudPlayerHandle>(null);

  const parsed = parseVideoUrl(videoUrl);
  const isNiconico = parsed?.platform === "niconico";

  // YouTube: pre-load API script. Niconico: pre-mount iframe.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    if (parsed?.platform === "youtube") {
      const io = new IntersectionObserver(
        ([entry]) => { if (entry.isIntersecting) { preloadYTApi(); io.disconnect(); } },
        { rootMargin: "400px" },
      );
      io.observe(el);
      return () => io.disconnect();
    }
    if (parsed?.platform === "niconico") {
      const io = new IntersectionObserver(
        ([entry]) => { if (entry.isIntersecting) { setNicoVisible(true); io.disconnect(); } },
        { rootMargin: "200px" },
      );
      io.observe(el);
      return () => io.disconnect();
    }
  }, [parsed?.platform]);

  useEffect(() => {
    setNicoReady(false);
  }, [parsed?.videoId]);

  const pauseActivePlayer = useCallback(() => {
    ytRef.current?.pause();
    scRef.current?.pause();
    nicoRef.current?.pause();
  }, []);

  const seekActivePlayer = useCallback((sec: number) => {
    ytRef.current?.seekTo(sec);
    scRef.current?.seekTo(sec);
    nicoRef.current?.seekTo(sec);
  }, []);

  const playActivePlayerAt = useCallback((sec: number) => {
    if (nicoRef.current) {
      nicoRef.current.playAt(sec);
      return;
    }
    ytRef.current?.playAt(sec);
    scRef.current?.playAt(sec);
  }, []);

  const handleTimeUpdate = useCallback((t: number) => {
    currentTimeRef.current = t;
    setCurrentTime(t);
    onPreviewTimeChange?.(t);
    // Editor preview owns end detection exclusively: the players suppress
    // their own segment-end handling in this mode, because theirs would
    // fire in the same tick right after this callback and undo a loop
    // seek / clear the active range (#20 review blocker).
    if (editorPreviewRef.current) {
      const action = rangeEndAction(activeRangeRef.current, loopPreviewRef.current, t);
      if (action?.type === "loop") {
        playActivePlayerAt(action.seekTo);
      } else if (action?.type === "pause") {
        activeRangeRef.current = null;
        pauseActivePlayer();
      } else if (!activeRangeRef.current && t >= endSecRef.current + 0.3) {
        // Full-segment end with no active cue range: pause in place.
        pauseActivePlayer();
      }
    }
    if (onCueReached && !cueReachedRef.current && cues.length > 0) {
      const lastCue = cues[cues.length - 1];
      const lastCueEnd = lastCue.showAt + lastCue.duration;
      if (t >= lastCueEnd) {
        cueReachedRef.current = true;
        onCueReached();
      }
    }
  }, [cues, onCueReached, onPreviewTimeChange, pauseActivePlayer, playActivePlayerAt]);

  const reportDuration = useCallback(() => {
    if (!onPreviewDurationChange) return;
    const ytDuration = ytRef.current?.getDuration() || 0;
    if (ytDuration > 0) {
      onPreviewDurationChange(ytDuration);
      return;
    }
    scRef.current?.getDuration((sec) => {
      if (sec > 0) onPreviewDurationChange(sec);
    });
  }, [onPreviewDurationChange]);

  // Keep the active play range in sync when the user edits the playing
  // cue's boundaries mid-playback/loop (#20) — it is not a frozen snapshot.
  useEffect(() => {
    const range = activeRangeRef.current;
    if (!range || range.cueIndex == null) return;
    const cue = cues[range.cueIndex];
    if (!cue) {
      activeRangeRef.current = null;
      return;
    }
    range.start = cue.showAt;
    range.end = cue.showAt + cue.duration;
  }, [cues]);

  const handlePlaying = useCallback(() => {
    setHasPlayed(true);
    setIsPlaying(true);
    reportDuration();
    // Re-apply the slow-playback state: toggling 0.5x before the YouTube
    // player existed was a no-op, so apply it once playback starts (#20).
    if (slowRef.current) ytRef.current?.setPlaybackRate(0.5);
    if (pendingSeekRef.current != null) {
      const sec = pendingSeekRef.current;
      pendingSeekRef.current = null;
      seekActivePlayer(sec);
    }
    // onPlay (play-count reporting) fires once per segment play-through,
    // not on every pause/resume re-fire (#24 review F1).
    if (!playCountedRef.current) {
      playCountedRef.current = true;
      onPlay?.();
    }
  }, [onPlay, reportDuration, seekActivePlayer]);

  // Editor control surface (P1/P3/P4/P6): one shape for every platform.
  useEffect(() => {
    if (!previewControlRef) return;
    previewControlRef.current = {
      supportsRate: parsed?.platform === "youtube",
      seekTo: (sec: number) => {
        if (parsed?.platform === "niconico") {
          nicoRef.current?.seekTo(sec);
          return;
        }
        if (!expanded) {
          pendingSeekRef.current = sec;
          setExpanded(true);
          return;
        }
        seekActivePlayer(sec);
      },
      playRange: (start: number, end: number, cueIndex?: number) => {
        activeRangeRef.current = { start, end, cueIndex };
        if (parsed?.platform === "niconico") {
          setExpanded(true);
          nicoRef.current?.playAt(start);
          return;
        }
        if (!expanded) {
          pendingSeekRef.current = start;
          setExpanded(true);
          // Mount-on-click players autoplay the full segment; the range
          // end is still enforced by handleTimeUpdate.
          return;
        }
        playActivePlayerAt(start);
      },
      pause: pauseActivePlayer,
      step: (delta: number) => {
        const next = Math.max(0, Math.round((currentTimeRef.current + delta) * 10) / 10);
        if (parsed?.platform === "niconico") {
          pauseActivePlayer();
          nicoRef.current?.seekTo(next);
        } else if (!expanded) {
          // Player not mounted yet: route through the same pending-seek
          // path as seekTo so the shown position becomes real on mount,
          // instead of a phantom position capture could pick up (#20).
          pendingSeekRef.current = next;
          setExpanded(true);
        } else {
          pauseActivePlayer();
          seekActivePlayer(next);
        }
        currentTimeRef.current = next;
        setCurrentTime(next);
        onPreviewTimeChange?.(next);
      },
      setSlowPlayback: (slow: boolean) => {
        slowRef.current = slow;
        ytRef.current?.setPlaybackRate(slow ? 0.5 : 1);
      },
    };
  });

  const handlePaused = useCallback(() => {
    setIsPlaying(false);
  }, []);

  const handleSegmentEnd = useCallback(() => {
    if (editorPreviewRef.current) {
      // Editing: stay mounted and paused at the end so play()/playRange()
      // can replay immediately without remounting the iframes (P4).
      // Posted cards keep the collapse behaviour below.
      activeRangeRef.current = null;
      cueReachedRef.current = false;
      return;
    }
    setExpanded(false);
    setCurrentTime(0);
    setHasPlayed(false);
    setIsPlaying(false);
    cueReachedRef.current = false;
    playCountedRef.current = false;
    // Niconico: the iframe stays mounted; pause is sent by the player itself.
  }, []);

  const handlePlayClick = useCallback(() => {
    setExpanded(true);
  }, []);

  // Niconico: play is sent inside this user-activation handler.
  const handleNicoPlayClick = useCallback(() => {
    if (!nicoReady) return;
    setExpanded(true);
    nicoRef.current?.play();
  }, [nicoReady]);

  const activeCues = hasPlayed ? cues : [];

  if (!parsed) return null;

  const hasPlayer = parsed.platform !== "other";

  const playerProps = {
    startSec,
    endSec,
    onTimeUpdate: handleTimeUpdate,
    onPlaying: handlePlaying,
    onPaused: handlePaused,
    onSegmentEnd: handleSegmentEnd,
    // Editor preview: VideoSegment owns segment-end detection exclusively.
    suppressSegmentEnd: editorPreview,
  };

  return (
    <div ref={rootRef}>
      {/* Niconico: pre-mounted, always in DOM when visible. Play button overlays it. */}
      {isNiconico && nicoVisible && (
        <div className="relative">
          <NiconicoPlayer
            ref={nicoRef}
            videoId={parsed.videoId}
            onThumbnail={setNicoThumbnail}
            onReady={() => setNicoReady(true)}
            {...playerProps}
          />
          {expanded && <Subtitle cues={activeCues} currentTime={currentTime} />}
          {isPlaying && (
            <div className="absolute top-2 right-2 z-20 pointer-events-none bg-black/40 rounded-md px-1.5 py-1">
              <EqualizerBars />
            </div>
          )}
          {/* Show the unified Play button whenever playback has not started yet.
              This is decoupled from `expanded`: a deep-linked (autoExpand) Niconico
              card is expanded from the start but still needs the button so the
              user gesture can send seek+play (autoplay is blocked without it). */}
          {!hasPlayed && (
            <button
              onClick={handleNicoPlayClick}
              aria-label={t.postCard.play}
              disabled={!nicoReady}
              className="absolute inset-0 z-20 w-full hover:opacity-90 transition-opacity
                         disabled:cursor-wait disabled:opacity-80
                         focus-visible:outline-2 focus-visible:outline-neon-blue"
            >
              {nicoThumbnail ? (
                <img
                  src={nicoThumbnail}
                  alt=""
                  className="w-full h-full object-cover rounded-lg"
                  loading="lazy"
                />
              ) : (
                <div className="w-full h-full bg-black/30 rounded-lg" />
              )}
              <div className="absolute inset-0 bg-black/40 flex flex-col items-center justify-center gap-1 text-white/80 rounded-lg">
                {nicoReady ? <Play size={36} /> : <WaveformLoader />}
                <span className="text-xs text-white/60">
                  {formatTime(startSec)} 〜 {formatTime(endSec)}
                </span>
              </div>
            </button>
          )}
        </div>
      )}

      {/* YouTube / SoundCloud: mount on click */}
      {!isNiconico && hasPlayer && expanded && (
        <div className="relative">
          {parsed.platform === "youtube" && (
            <YouTubePlayer ref={ytRef} videoId={parsed.videoId} {...playerProps} />
          )}
          {parsed.platform === "soundcloud" && (
            <SoundCloudPlayer ref={scRef} trackUrl={parsed.videoId} {...playerProps} />
          )}

          {!hasPlayed && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 rounded-lg pointer-events-none">
              <WaveformLoader />
            </div>
          )}

          {isPlaying && (
            <div className="absolute top-2 right-2 z-20 pointer-events-none bg-black/40 rounded-md px-1.5 py-1">
              <EqualizerBars />
            </div>
          )}

          {hasPlayed && (
            <div
              onClick={stoppable ? () => { setExpanded(false); setIsPlaying(false); setHasPlayed(false); setCurrentTime(0); playCountedRef.current = false; cueReachedRef.current = false; } : undefined}
              className={`absolute inset-0 z-10 rounded-lg ${stoppable ? "cursor-pointer" : ""}`}
              role={stoppable ? "button" : undefined}
              aria-label={stoppable ? "Stop" : undefined}
            />
          )}
          <Subtitle cues={activeCues} currentTime={currentTime} />
        </div>
      )}

      {/* "other" platform */}
      {parsed.platform === "other" && expanded && (
        <div className="relative">
          {(() => {
            let safeHref: string | null = null;
            try {
              const u = new URL(parsed.videoId);
              if (u.protocol === "https:" || u.protocol === "http:") safeHref = u.href;
            } catch { /* invalid */ }
            return (
              <div className="py-6 bg-black/30 flex items-center justify-center text-white/50 text-sm">
                {safeHref ? (
                  <a href={safeHref} target="_blank" rel="noopener noreferrer" className="underline hover:text-white/60">
                    {formatTime(startSec)}〜{formatTime(endSec)} →
                  </a>
                ) : (
                  <span>{formatTime(startSec)}〜{formatTime(endSec)}</span>
                )}
              </div>
            );
          })()}
          <Subtitle cues={activeCues} currentTime={currentTime} />
        </div>
      )}

      {/* Play button: YouTube/SoundCloud only (Niconico uses hole overlay) */}
      {!isNiconico && !expanded && (
        <button
          onClick={handlePlayClick}
          aria-label={t.postCard.play}
          className="relative w-full hover:opacity-90 transition-opacity
                     focus-visible:outline-2 focus-visible:outline-neon-blue"
        >
          {parsed.platform === "youtube" ? (
            <img
              src={`https://img.youtube.com/vi/${parsed.videoId}/mqdefault.jpg`}
              alt=""
              className="w-full aspect-video object-cover rounded-lg"
              loading="lazy"
            />
          ) : (
            <div className="w-full aspect-video bg-black/30 rounded-lg" />
          )}
          <div className="absolute inset-0 bg-black/40 flex flex-col items-center justify-center gap-1 text-white/80 rounded-lg">
            <Play size={36} />
            <span className="text-xs text-white/60">
              {formatTime(startSec)} 〜 {formatTime(endSec)}
            </span>
          </div>
        </button>
      )}
    </div>
  );
}
