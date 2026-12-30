import { useState, useEffect, useCallback, useRef } from "react";
import type { Pickup, PickupEntry, BanterLine } from "@/types";
import { useI18n, useI18nState } from "@/i18n";
import { recordPlay, fetchPost } from "@/lib/api";
import VideoSegment from "@/components/VideoSegment";
import { usePlaybackFocus } from "@/lib/playbackFocus";
import Reactions from "@/components/Reactions";
import { Mic, Wine, ChevronDown, ChevronUp, Share2 } from "lucide-react";

function interpolate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? key));
}

// Build the master's intro from non-empty parts only: each placeholder in
// the i18n templates is a pre-formatted fragment (with its punctuation), so
// an empty artist/song/year drops its fragment instead of leaving dangling
// separators like `by , .` or `「」`. When every part is empty, fall back to
// a generic intro sentence.
export function buildPickupIntro(
  template: string,
  fallback: string,
  locale: "ja" | "en",
  pick: PickupEntry,
): string {
  const artistName = pick.artistName.trim();
  const songTitle = pick.songTitle.trim();
  const year = pick.year > 0 ? pick.year : 0;
  if (!artistName && !songTitle && !year) return fallback;
  if (locale === "ja") {
    return interpolate(template, {
      artistPart: artistName ? (year || songTitle ? `${artistName}、` : artistName) : "",
      yearPart: year ? (songTitle ? `${year}年の` : `${year}年`) : "",
      songPart: songTitle ? `「${songTitle}」` : "",
    });
  }
  return interpolate(template, {
    songPart: songTitle ? `"${songTitle}"` : "",
    artistPart: artistName ? (songTitle ? ` by ${artistName}` : artistName) : "",
    yearPart: year ? (artistName || songTitle ? `, ${year}` : `${year}`) : "",
  });
}

// Build the share title from the misheard text, appending the artist only
// when it is non-empty (after trimming) so no dangling ` — ` remains.
export function buildPickupShareTitle(misheardText: string, artistName: string): string {
  const artist = artistName.trim();
  return artist ? `"${misheardText}" — ${artist}` : `"${misheardText}"`;
}

export default function PickupCorner() {
  const t = useI18n();
  const [allIds, setAllIds] = useState<string[]>([]);
  const [currentPickup, setCurrentPickup] = useState<Pickup | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archivePickups, setArchivePickups] = useState<Map<string, Pickup>>(new Map());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/pickups/index.json");
        const ids: string[] = await res.json();
        setAllIds(ids);
        if (ids.length === 0) {
          setLoading(false);
          return;
        }
        const latest = ids[ids.length - 1];
        const dataRes = await fetch(`/pickups/${latest}.json`);
        setCurrentPickup(await dataRes.json());
      } catch {
        // static file missing
      }
      setLoading(false);
    })();
  }, []);

  const loadedRef = useRef(new Set<string>());
  const loadArchivePickup = useCallback((id: string) => {
    if (loadedRef.current.has(id)) return;
    loadedRef.current.add(id);
    fetch(`/pickups/${id}.json`)
      .then((res) => res.json() as Promise<Pickup>)
      .then((data) => {
        setArchivePickups((prev) => new Map(prev).set(id, data));
      })
      .catch(() => {});
  }, []);

  const handleArchiveToggle = useCallback(() => {
    const next = !archiveOpen;
    setArchiveOpen(next);
    if (next) {
      const pastIds = allIds.slice(0, -1).reverse();
      pastIds.forEach(loadArchivePickup);
    }
  }, [archiveOpen, allIds, loadArchivePickup]);

  if (loading) {
    return <p className="text-center text-white/40 py-8">{t.pickup.loading}</p>;
  }

  if (!currentPickup || currentPickup.picks.length === 0) {
    return (
      <div className="text-center py-16 space-y-3">
        <Mic size={48} className="mx-auto text-white/30" />
        <p className="text-white/40">{t.pickup.empty}</p>
        <p className="text-xs text-white/40">{t.pickup.emptyHint}</p>
      </div>
    );
  }

  const pastIds = allIds.slice(0, -1).reverse();

  return (
    <div className="space-y-6">
      <PickupContent pickup={currentPickup} />

      {pastIds.length > 0 && (
        <div className="space-y-4">
          <button
            onClick={handleArchiveToggle}
            className="w-full flex items-center justify-center gap-2 py-2 text-xs text-white/30 hover:text-white/50 transition-colors
                       focus-visible:outline-2 focus-visible:outline-neon-blue"
          >
            {archiveOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            {t.pickup.archive} ({pastIds.length})
          </button>

          {archiveOpen && (
            <div className="space-y-8">
              {pastIds.map((id) => {
                const p = archivePickups.get(id);
                if (!p) return <p key={id} className="text-center text-white/30 text-xs py-4">{t.pickup.loading}</p>;
                return <PickupContent key={id} pickup={p} />;
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PickupContent({ pickup }: { pickup: Pickup }) {
  const t = useI18n();

  return (
    <div className="space-y-6">
      <div className="text-center space-y-1">
        <h2 className="text-lg font-bold neon-text-blue flex items-center justify-center gap-2">
          <Mic size={18} aria-hidden="true" />
          {pickup.title}
        </h2>
        <p className="text-xs text-white/30">{pickup.publishedAt} {t.pickup.updated}</p>
      </div>

      {pickup.picks.map((pick, i) => (
        <PickupItem key={i} pick={pick} index={i} />
      ))}

      <div className="flex items-center justify-center gap-3 pt-2 pb-1">
        <div className="w-10 h-px bg-gradient-to-l from-white/20 to-transparent" aria-hidden="true" />
        <p className="text-xs text-white/40">{t.pickup.closing}</p>
        <div className="w-10 h-px bg-gradient-to-r from-white/20 to-transparent" aria-hidden="true" />
      </div>
    </div>
  );
}

function PickupItem({ pick, index }: { pick: PickupEntry; index: number }) {
  const t = useI18n();
  // Playback focus (#24): same claim/recede behaviour as a regular post.
  // The index keeps the key unique even for duplicate unlinked entries
  // that share one videoUrl.
  const { isDimmed, reportPlaying } = usePlaybackFocus(
    `pickup:${pick.postId ?? `${pick.videoUrl}#${index}`}`,
  );
  const { locale } = useI18nState();
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [postReactions, setPostReactions] = useState<Record<string, number>>({});

  // Fetch reactions for linked post
  useEffect(() => {
    if (!pick.postId) return;
    fetchPost(pick.postId).then((post) => {
      if (post) setPostReactions(post.reactions);
    });
  }, [pick.postId]);

  const pickupCues = pick.cues && pick.cues.length > 0
    ? pick.cues
    : [{
        text: pick.misheardText,
        originalText: pick.originalText,
        showAt: pick.startSec,
        duration: pick.endSec - pick.startSec,
      }];

  const handleShare = () => {
    if (!pick.postId) return;
    const url = `${window.location.origin}/share/${pick.postId}`;
    if (navigator.share) {
      navigator.share({
        title: buildPickupShareTitle(pick.misheardText, pick.artistName),
        text: "#空耳",
        url,
      }).catch(() => {});
    } else {
      navigator.clipboard.writeText(url).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    }
  };

  const introText = buildPickupIntro(
    index === 0 ? t.pickup.introFirst : t.pickup.intro,
    index === 0 ? t.pickup.introFirstFallback : t.pickup.introFallback,
    // I18nState.locale is a plain string; narrow it here, keeping the
    // previous fallback behaviour (anything other than "ja" is English).
    locale === "ja" ? "ja" : "en",
    pick,
  );

  return (
    <article className={`space-y-3 focus-dim${isDimmed ? " is-dimmed" : ""}`}>
      {index > 0 && (
        <div className="flex items-center gap-3 py-2">
          <div className="flex-1 border-t border-white/10" />
          <span className="text-white/25 text-xs">&#9834;</span>
          <div className="flex-1 border-t border-white/10" />
        </div>
      )}

      {/* Intro: master introduces the song */}
      <div className="flex items-start gap-2">
        <div
          className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center bg-neon-blue/20 text-neon-blue"
          aria-hidden="true"
        >
          <Wine size={14} />
        </div>
        <div className="max-w-[80%] rounded-lg rounded-tl-none px-3 py-2 text-sm leading-relaxed bg-neon-blue/10 text-white/80">
          {introText}
        </div>
      </div>

      {/* Video player — same as a regular post */}
      <VideoSegment
        videoUrl={pick.videoUrl}
        startSec={pick.startSec}
        endSec={pick.endSec}
        cues={pickupCues}
        onCueReached={() => setRevealed(true)}
        onPlay={() => { if (pick.postId) recordPlay(pick.postId); }}
        onPlayingChange={reportPlaying}
      />

      {/* Misheard text + banter — auto-revealed on playback */}
      {revealed && (
        <div className="space-y-3 animate-fade-in">
          <div className="neon-border rounded-lg p-3 space-y-2 text-center">
            {pickupCues.length > 1 ? (
              pickupCues.map((cue, ci) => (
                <div key={ci} className="space-y-0.5">
                  <p className="text-lg font-bold text-white/90">
                    &ldquo;{cue.text}&rdquo;
                  </p>
                  {cue.originalText && (
                    <p className="text-xs text-white/40">{cue.originalText}</p>
                  )}
                </div>
              ))
            ) : (
              <>
                <p className="text-lg font-bold text-white/90">
                  &ldquo;{pick.misheardText}&rdquo;
                </p>
                {pick.originalText && (
                  <p className="text-xs text-white/40">{pick.originalText}</p>
                )}
              </>
            )}
          </div>

          {/* Banter */}
          <div className="space-y-2 pl-2">
            {pick.banter.map((line, j) => (
              <BanterBubble key={j} line={line} />
            ))}
          </div>

          {/* Reactions */}
          {pick.postId && (
            <Reactions postId={pick.postId} initialReactions={postReactions} />
          )}

          {/* Share */}
          <div className="flex justify-end">
            <button
              onClick={handleShare}
              className="flex items-center gap-1 text-xs text-white/30 hover:text-white/50
                         min-h-[44px] px-3
                         focus-visible:outline-2 focus-visible:outline-neon-blue"
            >
              <Share2 size={12} />
              {copied ? t.pickup.copied : t.share}
            </button>
          </div>
        </div>
      )}
    </article>
  );
}

function BanterBubble({ line }: { line: BanterLine }) {
  const isMaster = line.speaker === "master";

  return (
    <div className={`flex items-start gap-2 ${isMaster ? "" : "flex-row-reverse"}`}>
      <div
        className={`shrink-0 w-7 h-7 rounded-full flex items-center justify-center
          ${isMaster ? "bg-neon-blue/20 text-neon-blue" : "bg-neon-yellow/20 text-neon-yellow"}`}
        aria-hidden="true"
      >
        {isMaster ? <Wine size={14} /> : <BeerMugIcon size={14} />}
      </div>
      <div
        className={`max-w-[80%] rounded-lg px-3 py-2 text-sm leading-relaxed
          ${isMaster
            ? "bg-neon-blue/10 text-white/80 rounded-tl-none"
            : "bg-neon-yellow/10 text-white/80 rounded-tr-none"
          }`}
      >
        {line.text}
      </div>
    </div>
  );
}

function BeerMugIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* Mug body */}
      <path d="M5 6h10v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6z" />
      {/* Handle */}
      <path d="M15 9h2a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-2" />
      {/* Foam */}
      <path d="M5 6c0-1 .5-2 2.5-2s2 1.2 2.5 2c.5-.8 1-2 2.5-2s2.5 1 2.5 2" />
    </svg>
  );
}
