import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";

/**
 * Playback focus (Issue #24): while one post is playing, every other post
 * and the surrounding chrome recede (slow fade — see `.focus-dim` in
 * index.css) so the viewer can concentrate on the playing video.
 *
 * State is a single `playingKey` (the card that is currently playing).
 * Any card may claim it by reporting "playing"; a card may only clear its
 * own claim, so a late pause event from a previously-playing card never
 * cancels the focus of the card that took over.
 */
export function nextPlayingKey(
  prev: string | null,
  key: string,
  playing: boolean,
): string | null {
  if (playing) return key;
  return prev === key ? null : prev;
}

interface PlaybackFocusValue {
  playingKey: string | null;
  reportPlaying: (key: string, playing: boolean) => void;
}

const PlaybackFocusContext = createContext<PlaybackFocusValue>({
  playingKey: null,
  reportPlaying: () => {},
});

export function PlaybackFocusProvider({ children }: { children: ReactNode }) {
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const reportPlaying = useCallback((key: string, playing: boolean) => {
    setPlayingKey((prev) => nextPlayingKey(prev, key, playing));
  }, []);
  return (
    <PlaybackFocusContext.Provider value={{ playingKey, reportPlaying }}>
      {children}
    </PlaybackFocusContext.Provider>
  );
}

/** True while any post is playing (used to recede the header/footer chrome). */
export function useFocusActive(): boolean {
  return useContext(PlaybackFocusContext).playingKey !== null;
}

/**
 * Per-card focus wiring: returns whether this card should recede and a
 * stable callback to forward to VideoSegment's `onPlayingChange`.
 */
export function usePlaybackFocus(key: string): {
  isDimmed: boolean;
  reportPlaying: (playing: boolean) => void;
} {
  const { playingKey, reportPlaying } = useContext(PlaybackFocusContext);
  const report = useCallback(
    (playing: boolean) => reportPlaying(key, playing),
    [key, reportPlaying],
  );
  return {
    isDimmed: playingKey !== null && playingKey !== key,
    reportPlaying: report,
  };
}
