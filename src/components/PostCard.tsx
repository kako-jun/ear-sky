import { useState, useCallback } from "react";
import { Post } from "@/types";
import { VALID_TAGS } from "@/shared/domain";
import { parseVideoUrl } from "@/lib/video";
import { recordPlay, deletePost } from "@/lib/api";
import { getStorageValue } from "@/lib/storage";
import { useI18n, useI18nState } from "@/i18n";
import VideoSegment, { type PreviewPlayerControl } from "./VideoSegment";
import { usePlaybackFocus } from "@/lib/playbackFocus";
import Reactions from "./Reactions";
import ShareButton from "./ShareButton";
import PlatformIcon from "./PlatformIcon";
import { Eye, Copy, Check, ExternalLink, Headphones, Trash2 } from "lucide-react";

interface Props {
  post: Post;
  showPlayer?: boolean;
  /** Preview mode: show skeleton for ID/date, hide reactions */
  preview?: boolean;
  onDeleted?: (id: string) => void;
  /** When provided (and not preview/deleted), the share button renders inside the card (#22/#24). */
  onShare?: () => void;
  /** Editor preview wiring (#20): passed through to VideoSegment. */
  editorPreview?: boolean;
  previewControlRef?: React.MutableRefObject<PreviewPlayerControl | null>;
  onPreviewTimeChange?: (sec: number) => void;
  onPreviewDurationChange?: (sec: number) => void;
  loopPreview?: boolean;
}

export default function PostCard({ post, showPlayer = false, preview = false, onDeleted, onShare, editorPreview = false, previewControlRef, onPreviewTimeChange, onPreviewDurationChange, loopPreview = false }: Props) {
  const t = useI18n();
  const { locale } = useI18nState();
  const [revealed, setRevealed] = useState(preview);
  const [idCopied, setIdCopied] = useState(false);
  const [showDeleteInput, setShowDeleteInput] = useState(false);
  const [deleteKeyInput, setDeleteKeyInput] = useState(() => getStorageValue("deleteKey") || "");
  const [deleteError, setDeleteError] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);
  // Playback focus (#24): recede while another post plays. The editor
  // preview never claims or receives focus.
  const { isDimmed: focusDimmed, reportPlaying } = usePlaybackFocus(post.id);
  const isDimmed = !preview && !editorPreview && focusDimmed;

  const copyId = useCallback(() => {
    navigator.clipboard.writeText(post.id).then(() => {
      setIdCopied(true);
      setTimeout(() => setIdCopied(false), 1500);
    }).catch(() => {});
  }, [post.id]);

  // In editor preview, empty artist/title showed a bare "-" (usePostPayload
  // used to emit "-"). Show an explicit "not entered yet" instead.
  // Whitespace-only values (including full-width spaces) count as empty,
  // matching the trim-based checks in OGP/Pickup; the trimmed value is also
  // what gets displayed. A legacy "-" stays non-empty after trimming.
  const displayTitle = post.songTitle.trim() || (preview ? t.postCard.notEntered : "");
  const displayArtist = post.artistName.trim() || (preview ? t.postCard.notEntered : "");
  // Non-preview cards with an empty song title use the artist as the video
  // link text; if both are empty, the link gets an aria-label instead so it
  // never becomes an icon-only link with no accessible name.
  const linkText = displayTitle || displayArtist;

  return (
    <article className={`space-y-3 bg-bar-counter/55 backdrop-blur-md border border-white/10 rounded-xl shadow-lg shadow-black/30 p-4 focus-dim${isDimmed ? " is-dimmed" : ""}`}>
      {/* Song title / Artist / Era / Lang */}
      <div>
        {(() => {
          const parsed = parseVideoUrl(post.videoUrl);
          const href = parsed?.platform === "youtube"
            ? `https://www.youtube.com/watch?v=${parsed.videoId}`
            : parsed?.platform === "niconico"
            ? `https://www.nicovideo.jp/watch/${parsed.videoId}`
            : parsed?.platform === "soundcloud"
            ? parsed.videoId
            : null;
          return href ? (
            <a href={href} target="_blank" rel="noopener noreferrer"
               aria-label={linkText ? undefined : t.postCard.videoLink}
               className="text-sm text-white/70 font-medium truncate hover:text-white/90 transition-colors flex items-center gap-1.5">
              <PlatformIcon platform={parsed!.platform} size={14} className="shrink-0 text-white/40" />
              {linkText}
              <ExternalLink size={11} className="shrink-0 text-white/40" />
            </a>
          ) : (
            <p className="text-sm text-white/70 font-medium truncate">{displayTitle}</p>
          );
        })()}
        <p className="text-xs text-white/55 truncate">
          {displayArtist}
          {post.era && (
            <span className="ml-1.5 text-white/55">({post.era})</span>
          )}
          <span className="ml-1.5 text-white/55">{post.sourceLang.toUpperCase()}→{post.targetLang.toUpperCase()}</span>
        </p>
      </div>

      {/* Video player */}
      <VideoSegment
        videoUrl={post.videoUrl}
        startSec={post.startSec}
        endSec={post.endSec}
        cues={post.cues}
        autoExpand={showPlayer}
        stoppable={preview}
        editorPreview={editorPreview}
        previewControlRef={previewControlRef}
        onPreviewTimeChange={onPreviewTimeChange}
        onPreviewDurationChange={onPreviewDurationChange}
        loopPreview={loopPreview}
        onCueReached={() => setRevealed(true)}
        onPlay={() => { if (!preview) recordPlay(post.id); }}
        onPlayingChange={preview || editorPreview ? undefined : reportPlaying}
      />

      {/* Reveal — only after playback reaches cue region */}
      {!revealed ? (
        <div className="w-full py-3 rounded-lg border border-white/10 text-white/55 text-sm
                        flex items-center justify-center gap-2">
          <Eye size={16} />
          {t.postCard.revealHint}
        </div>
      ) : (
        <div className={`space-y-3${preview ? "" : " animate-fade-in"}`}>
          <div className="neon-border rounded-lg p-3 space-y-2 text-center">
            {post.cues.length > 1 ? (
              post.cues.map((cue, i) => (
                <div key={i} className="space-y-0.5">
                  <p className="text-lg font-bold text-white/90">
                    &ldquo;{cue.text}&rdquo;
                  </p>
                  {cue.originalText && (
                    <p className="text-xs text-white/55">{cue.originalText}</p>
                  )}
                </div>
              ))
            ) : (
              <>
                <p className="text-lg font-bold text-white/90">
                  &ldquo;{post.misheardText}&rdquo;
                </p>
                {post.originalText && (
                  <p className="text-xs text-white/55">{post.originalText}</p>
                )}
              </>
            )}
          </div>

          {post.comment && (
            <p className="text-sm text-white/55 italic text-center">
              &ldquo;{post.comment}&rdquo;
            </p>
          )}
        </div>
      )}

      {/* Tags */}
      {post.tags && post.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-1">
          {post.tags.map((tagId) => {
            const tag = VALID_TAGS.find((t) => t.id === tagId);
            if (!tag) return null;
            return (
              <span key={tagId} className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/5 text-white/55 border border-white/10">
                {locale === "ja" ? tag.labelJa : tag.labelEn}
              </span>
            );
          })}
        </div>
      )}

      {/* Meta line — all secondary info in one row */}
      <div className="flex items-center gap-2 text-[10px] text-white/55 font-mono">
        {preview ? (
          <span className="inline-block w-16 h-3 bg-white/10 rounded animate-pulse" />
        ) : (
          <button
            onClick={copyId}
            className="flex items-center gap-0.5 hover:text-white/60 transition-colors"
            title={post.id}
          >
            {idCopied ? <Check size={9} /> : <Copy size={9} />}
            {post.id.slice(0, 8)}
          </button>
        )}
        <span className="text-white/30">|</span>
        {preview ? (
          <span className="inline-block w-20 h-3 bg-white/10 rounded animate-pulse" />
        ) : (
          <time dateTime={post.createdAt}>{post.createdAt.slice(0, 10)}</time>
        )}
        <span className="text-white/30">|</span>
        <span className="font-sans">{post.nickname || "Anonymous"}</span>
        {!preview && (
          <span className="ml-auto flex items-center gap-2">
            {post.playCount > 0 && (
              <span className="flex items-center gap-0.5">
                <Headphones size={10} />
                {post.playCount}
              </span>
            )}
            {!deleted && !showDeleteInput && (
              <button
                onClick={() => setShowDeleteInput(true)}
                className="text-white/35 hover:text-red-400/60 transition-colors p-1.5 -m-1.5"
                title={t.postCard.deleteTitle}
              >
                <Trash2 size={12} />
              </button>
            )}
          </span>
        )}
      </div>

      {/* Delete */}
      {!preview && deleted && (
        <p className="text-xs text-white/55 text-center py-2">{t.postCard.deleted}</p>
      )}
      {!preview && !deleted && showDeleteInput && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!deleteKeyInput.trim() || deleting) return;
              setDeleting(true);
              setDeleteError(false);
              try {
                await deletePost(post.id, deleteKeyInput.trim());
                if (onDeleted) {
                  onDeleted(post.id);
                } else {
                  setDeleted(true);
                }
              } catch {
                setDeleteError(true);
                setDeleting(false);
              }
            }}
            className="flex items-center gap-2"
          >
            <input
              type="password"
              value={deleteKeyInput}
              onChange={(e) => { setDeleteKeyInput(e.target.value); setDeleteError(false); }}
              placeholder={t.postCard.deleteKeyPlaceholder}
              autoComplete="off"
              disabled={deleting}
              className={`flex-1 bg-black/30 border rounded px-2 py-1 text-xs text-white
                placeholder:text-white/30 focus:outline-none focus:border-neon-blue/50
                disabled:opacity-50
                ${deleteError ? "border-red-400" : "border-white/20"}`}
              autoFocus
            />
            {deleteError && (
              <span className="text-[10px] text-red-400">{t.postCard.deleteKeyWrong}</span>
            )}
            <button
              type="submit"
              disabled={!deleteKeyInput.trim() || deleting}
              className="text-xs text-red-400 hover:text-red-300 disabled:opacity-30
                         min-h-[32px] px-2 focus-visible:outline-2 focus-visible:outline-neon-blue"
            >
              {deleting ? "..." : t.postCard.deleteConfirm}
            </button>
            <button
              type="button"
              onClick={() => { setShowDeleteInput(false); setDeleteError(false); }}
              disabled={deleting}
              className="text-xs text-white/30 hover:text-white/50 disabled:opacity-30 min-h-[32px] px-1"
            >
              ✕
            </button>
          </form>
      )}

      {!preview && <Reactions postId={post.id} initialReactions={post.reactions} />}

      {/* Share — inside the card panel (#22/#24) */}
      {!preview && !deleted && onShare && <ShareButton onShare={onShare} />}
    </article>
  );
}
