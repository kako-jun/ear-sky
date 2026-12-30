import { useEffect, useRef, useCallback, useState, useImperativeHandle, forwardRef } from "react";
import { useI18n } from "@/i18n";
import { playerShouldEndSegment } from "@/lib/cueTiming";

declare global {
  interface Window {
    YT: typeof YT;
    onYouTubeIframeAPIReady: () => void;
  }
}

const PRE_MARGIN = 5;
const POST_MARGIN = 0.3;

export interface YouTubePlayerHandle {
  seekTo: (sec: number) => void;
  getDuration: () => number;
  play: () => void;
  playAt: (sec: number) => void;
  pause: () => void;
  setPlaybackRate: (rate: number) => void;
}

interface Props {
  videoId: string;
  startSec: number;
  endSec: number;
  onTimeUpdate?: (currentTime: number) => void;
  onPlaying?: () => void;
  onPaused?: () => void;
  onSegmentEnd?: () => void;
  onReady?: () => void;
  /** Editor preview: VideoSegment owns segment-end detection (#20). */
  suppressSegmentEnd?: boolean;
}

let apiLoaded = false;
let apiReady = false;
const readyCallbacks: (() => void)[] = [];

/** Pre-load the YouTube IFrame API script (no iframe created). */
export function preloadYTApi() {
  if (apiLoaded) return;
  apiLoaded = true;
  const tag = document.createElement("script");
  tag.src = "https://www.youtube.com/iframe_api";
  document.head.appendChild(tag);
  window.onYouTubeIframeAPIReady = () => {
    apiReady = true;
    readyCallbacks.forEach((cb) => cb());
    readyCallbacks.length = 0;
  };
}

function whenApiReady(cb: () => void) {
  if (apiReady) {
    cb();
  } else {
    readyCallbacks.push(cb);
    preloadYTApi();
  }
}

const YouTubePlayer = forwardRef<YouTubePlayerHandle, Props>(function YouTubePlayer({
  videoId,
  startSec,
  endSec,
  onTimeUpdate,
  onPlaying,
  onPaused,
  onSegmentEnd,
  onReady,
  suppressSegmentEnd = false,
}, ref) {
  const t = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YT.Player | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [error, setError] = useState(false);

  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;
  const onPlayingRef = useRef(onPlaying);
  onPlayingRef.current = onPlaying;
  const onPausedRef = useRef(onPaused);
  onPausedRef.current = onPaused;
  const onSegmentEndRef = useRef(onSegmentEnd);
  onSegmentEndRef.current = onSegmentEnd;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const endSecRef = useRef(endSec);
  endSecRef.current = endSec;
  const suppressRef = useRef(suppressSegmentEnd);
  suppressRef.current = suppressSegmentEnd;

  const playStart = Math.max(0, startSec - PRE_MARGIN);

  useImperativeHandle(ref, () => ({
    seekTo: (sec: number) => {
      playerRef.current?.seekTo(sec, true);
    },
    getDuration: () => {
      return playerRef.current?.getDuration() || 0;
    },
    play: () => {
      const p = playerRef.current;
      if (!p) return;
      p.seekTo(playStart, true);
      p.playVideo();
    },
    playAt: (sec: number) => {
      const p = playerRef.current;
      if (!p) return;
      p.seekTo(sec, true);
      p.playVideo();
    },
    pause: () => {
      playerRef.current?.pauseVideo();
    },
    setPlaybackRate: (rate: number) => {
      playerRef.current?.setPlaybackRate(rate);
    },
  }));

  const startTimer = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      if (!playerRef.current) return;
      const t = playerRef.current.getCurrentTime();
      onTimeUpdateRef.current?.(t);
      // In editor mode the parent owns end detection via onTimeUpdate;
      // pausing here in the same tick would undo its loop seek (#20).
      if (t >= endSecRef.current + POST_MARGIN && playerShouldEndSegment(suppressRef.current, false)) {
        playerRef.current.pauseVideo();
        if (timerRef.current) clearInterval(timerRef.current);
        onSegmentEndRef.current?.();
      }
    }, 100);
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    whenApiReady(() => {
      if (playerRef.current) {
        playerRef.current.destroy();
      }

      const div = document.createElement("div");
      div.id = "yt-player-" + videoId;
      el.innerHTML = "";
      el.appendChild(div);

      playerRef.current = new window.YT.Player(div.id, {
        width: "100%",
        height: "100%",
        videoId,
        playerVars: {
          start: Math.floor(playStart),
          autoplay: 1,
          playsinline: 1,
          controls: 1,
          disablekb: 1,
          modestbranding: 1,
          rel: 0,
          fs: 0,
          iv_load_policy: 3,
        },
        events: {
          onReady: () => {
            onReadyRef.current?.();
          },
          onStateChange: (e: YT.OnStateChangeEvent) => {
            if (e.data === window.YT.PlayerState.PLAYING) {
              onPlayingRef.current?.();
              startTimer();
            } else {
              if (timerRef.current) clearInterval(timerRef.current);
              if (
                e.data === window.YT.PlayerState.PAUSED ||
                e.data === window.YT.PlayerState.ENDED ||
                e.data === window.YT.PlayerState.BUFFERING ||
                e.data === window.YT.PlayerState.CUED
              ) {
                // BUFFERING/CUED: not actually playing either — the EQ must
                // not animate through a stall. PLAYING re-fires on resume.
                onPausedRef.current?.();
              }
            }
          },
          onError: () => setError(true),
        },
      });
    });

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (playerRef.current) {
        try { playerRef.current.destroy(); } catch { /* ignore */ }
      }
    };
  }, [videoId, startTimer]);

  if (error) {
    return (
      <div className="aspect-video w-full rounded-lg bg-black/30 flex items-center justify-center text-white/50 text-sm">
        {t.youtube.cannotPlay}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="aspect-video w-full rounded-lg overflow-hidden bg-black/50"
    />
  );
});

export default YouTubePlayer;
