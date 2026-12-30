import { useRef, useEffect, useState, forwardRef, useImperativeHandle } from "react";
import { useI18n } from "@/i18n";
import { playerShouldEndSegment } from "@/lib/cueTiming";

const PRE_MARGIN = 5;
const POST_MARGIN = 0.3;

export interface SoundCloudPlayerHandle {
  play: () => void;
  playAt: (sec: number) => void;
  pause: () => void;
  seekTo: (sec: number) => void;
  getDuration: (cb: (sec: number) => void) => void;
  getPosition: (cb: (sec: number) => void) => void;
}

interface Props {
  trackUrl: string;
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

declare global {
  interface Window {
    SC: {
      Widget: {
        (el: HTMLIFrameElement): SCWidget;
        Events: {
          READY: string;
          PLAY: string;
          PAUSE: string;
          FINISH: string;
          PLAY_PROGRESS: string;
          ERROR: string;
        };
      };
    };
  }
}

interface SCWidget {
  bind(event: string, cb: (data?: SCProgressData) => void): void;
  unbind(event: string): void;
  play(): void;
  pause(): void;
  seekTo(ms: number): void;
  getPosition(cb: (ms: number) => void): void;
  getDuration(cb: (ms: number) => void): void;
}

interface SCProgressData {
  currentPosition: number;
  relativePosition: number;
}

let apiPromise: Promise<void> | null = null;

function loadSCApi(): Promise<void> {
  if (window.SC) return Promise.resolve();
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = "https://w.soundcloud.com/player/api.js";
    tag.onload = () => resolve();
    tag.onerror = () => {
      apiPromise = null;
      reject(new Error("Failed to load SoundCloud API"));
    };
    document.head.appendChild(tag);
  });
  return apiPromise;
}

const SoundCloudPlayer = forwardRef<SoundCloudPlayerHandle, Props>(function SoundCloudPlayer({
  trackUrl,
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
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const widgetRef = useRef<SCWidget | null>(null);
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
  const segmentEndedRef = useRef(false);
  const suppressRef = useRef(suppressSegmentEnd);
  suppressRef.current = suppressSegmentEnd;
  // Widget commands issued before READY are dropped by the widget, so a
  // seek/play requested early is queued and flushed on READY (#20).
  const readyRef = useRef(false);
  const pendingSeekMsRef = useRef<number | null>(null);
  const pendingPlayRef = useRef(false);

  const playStart = Math.max(0, startSec - PRE_MARGIN);

  useImperativeHandle(ref, () => ({
    play: () => {
      const w = widgetRef.current;
      if (!w) return;
      segmentEndedRef.current = false;
      if (!readyRef.current) {
        pendingSeekMsRef.current = playStart * 1000;
        pendingPlayRef.current = true;
        return;
      }
      w.seekTo(playStart * 1000);
      w.play();
    },
    playAt: (sec: number) => {
      const w = widgetRef.current;
      if (!w) return;
      segmentEndedRef.current = false;
      if (!readyRef.current) {
        pendingSeekMsRef.current = sec * 1000;
        pendingPlayRef.current = true;
        return;
      }
      w.seekTo(sec * 1000);
      w.play();
    },
    pause: () => {
      pendingPlayRef.current = false;
      widgetRef.current?.pause();
    },
    seekTo: (sec: number) => {
      const w = widgetRef.current;
      if (!w) return;
      segmentEndedRef.current = false;
      if (!readyRef.current) {
        pendingSeekMsRef.current = sec * 1000;
        return;
      }
      w.seekTo(sec * 1000);
    },
    getDuration: (cb: (sec: number) => void) => {
      widgetRef.current?.getDuration((ms) => cb(ms / 1000));
    },
    getPosition: (cb: (sec: number) => void) => {
      widgetRef.current?.getPosition((ms) => cb(ms / 1000));
    },
  }), [playStart]);

  const embedUrl = `https://w.soundcloud.com/player/?url=${encodeURIComponent(trackUrl)}&auto_play=true&color=%23ff4d8d&show_artwork=true&show_user=false&show_playcount=false&buying=false&sharing=false&download=false`;

  useEffect(() => {
    const iframe = iframeRef.current;
    if (!iframe) return;

    loadSCApi().then(() => {
      const widget = window.SC.Widget(iframe);
      widgetRef.current = widget;

      widget.bind(window.SC.Widget.Events.READY, () => {
        readyRef.current = true;
        // Seek to segment start (auto_play=true starts from beginning);
        // a queued editor seek/play wins over the default position.
        const pendingSeek = pendingSeekMsRef.current;
        pendingSeekMsRef.current = null;
        widget.seekTo(pendingSeek ?? playStart * 1000);
        if (pendingPlayRef.current) {
          pendingPlayRef.current = false;
          widget.play();
        }
        onReadyRef.current?.();
      });

      widget.bind(window.SC.Widget.Events.PLAY, () => {
        onPlayingRef.current?.();
      });

      widget.bind(window.SC.Widget.Events.PAUSE, () => {
        onPausedRef.current?.();
      });

      widget.bind(window.SC.Widget.Events.FINISH, () => {
        onPausedRef.current?.();
      });

      widget.bind(window.SC.Widget.Events.PLAY_PROGRESS, (data) => {
        if (!data) return;
        const currentSec = data.currentPosition / 1000;
        onTimeUpdateRef.current?.(currentSec);
        // Editor mode: the parent owns end detection via onTimeUpdate;
        // pausing here in the same tick would undo its loop seek (#20).
        if (currentSec >= endSecRef.current + POST_MARGIN && playerShouldEndSegment(suppressRef.current, segmentEndedRef.current)) {
          segmentEndedRef.current = true;
          widget.pause();
          onSegmentEndRef.current?.();
        }
      });

      widget.bind(window.SC.Widget.Events.ERROR, () => {
        setError(true);
      });
    });

    return () => {
      widgetRef.current = null;
      readyRef.current = false;
    };
  }, [trackUrl]);

  if (error) {
    return (
      <div className="w-full h-[166px] rounded-lg bg-black/30 flex items-center justify-center text-white/50 text-sm">
        {t.soundcloud.cannotPlay}
      </div>
    );
  }

  return (
    <div className="w-full rounded-lg overflow-hidden bg-black/50">
      <iframe
        ref={iframeRef}
        src={embedUrl}
        className="w-full h-[166px]"
        allow="autoplay"
        title="SoundCloud"
      />
    </div>
  );
});

export default SoundCloudPlayer;
