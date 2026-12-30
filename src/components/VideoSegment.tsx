import { useState, useCallback, useRef, useEffect } from "react";
import { SubtitleCue } from "@/types";
import { formatTime, parseVideoUrl } from "@/lib/video";
import { useI18n } from "@/i18n";
import YouTubePlayer, { YouTubePlayerHandle, preloadYTApi } from "./YouTubePlayer";
import NiconicoPlayer, { NiconicoPlayerHandle } from "./NiconicoPlayer";
import SoundCloudPlayer, { SoundCloudPlayerHandle } from "./SoundCloudPlayer";
import Subtitle from "./Subtitle";
import { Play } from "lucide-react";
import WaveformLoader from "./motifs/WaveformLoader";
import EqualizerBars from "./motifs/EqualizerBars";

interface Props {
  videoUrl: string;
  startSec: number;
  endSec: number;
  cues: SubtitleCue[];
  autoExpand?: boolean;
  stoppable?: boolean;
  onCueReached?: () => void;
  onPlay?: () => void;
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
}: Props) {
  const t = useI18n();
  const [currentTime, setCurrentTime] = useState(0);
  const [expanded, setExpanded] = useState(autoExpand);
  const [hasPlayed, setHasPlayed] = useState(false);
  // True only while actually playing (false when paused / ended). Used
  // solely for the EqualizerBars visibility — hasPlayed keeps its own
  // semantics for cues and the loading overlay.
  const [isPlaying, setIsPlaying] = useState(false);
  const [nicoVisible, setNicoVisible] = useState(autoExpand);
  const [nicoReady, setNicoReady] = useState(false);
  const [nicoThumbnail, setNicoThumbnail] = useState<string | null>(null);
  const cueReachedRef = useRef(false);
  // onPlay (play-count reporting) must fire once per segment play-through,
  // not on every pause/resume: players re-fire onPlaying when resuming.
  // Reset in handleSegmentEnd so a fresh replay counts again.
  const playCountedRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);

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

  const handleTimeUpdate = useCallback((t: number) => {
    setCurrentTime(t);
    if (onCueReached && !cueReachedRef.current && cues.length > 0) {
      const lastCue = cues[cues.length - 1];
      const lastCueEnd = lastCue.showAt + lastCue.duration;
      if (t >= lastCueEnd) {
        cueReachedRef.current = true;
        onCueReached();
      }
    }
  }, [cues, onCueReached]);

  const handlePlaying = useCallback(() => {
    setHasPlayed(true);
    setIsPlaying(true);
    if (!playCountedRef.current) {
      playCountedRef.current = true;
      onPlay?.();
    }
  }, [onPlay]);

  const handlePaused = useCallback(() => {
    setIsPlaying(false);
  }, []);

  const handleSegmentEnd = useCallback(() => {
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
