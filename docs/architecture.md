# Architecture

## System Overview

```
[Browser] → [CF Pages (static SPA)] → [Pages Functions (Hono API)] → [D1 (SQLite)]
                                   ↕
                          [YouTube/Niconico/SoundCloud embedded players]
                          [Nostalgic Counter API]
                          [noembed.com (oEmbed proxy)]
                          [/share/:id → Dynamic OGP (bot meta tags)]
                          [/pickups/*.json → Static pickup data]
```

## API Endpoints

| Method | Path | Description |
|---|---|---|
| GET | /api/posts | List posts (?sort=new\|likes&q=&sourceLang=&targetLang=&tags=&limit&offset) |
| GET | /api/posts/:id | Get single post |
| POST | /api/posts | Create post (rate limit: 30s/1 per IP) |
| DELETE | /api/posts/:id | Delete post (deleteKey required) |
| PUT | /api/posts/:id/reaction | Set/switch emoji reaction (1 per user per post) |
| DELETE | /api/posts/:id/reaction | Remove your reaction |
| POST | /api/posts/:id/play | Increment play count (fire-and-forget) |
| GET | /share/:id | Dynamic OGP for bots, redirect for browsers |

## Playback Architecture

### 概要

3プラットフォームそれぞれ異なる制約があり、共通のアプローチが存在しない。
以下にセッション94で判明した調査結果を記録する（ニコニコの postMessage は
2026-07 に jsapi ハンドシェイクで動作すると判明。当時の「効かない」結論は誤りだった）。

### 試行した全アプローチと結果

#### iframe隠蔽方式（pre-mount + 隠す）

| 隠し方 | YouTube | Niconico | SoundCloud |
|---|---|---|---|
| `display:none` (Tailwind `hidden`) | onStateChange等JSコールバック死亡 | postMessageが届かない（プレイヤーJS未初期化?） | 未検証 |
| `clip-path: inset(100%)` | JSコールバック死亡 | 未検証 | 未検証 |
| `visibility: hidden` | JSコールバック死亡（セッション93で確認） | 未検証 | 未検証 |
| `opacity: 0` | 未検証 | 未検証 | 未検証 |

**結論**: iframe を隠すとYouTubeのJSコールバックが壊れる。ニコニコは `display:none` だとプレイヤーJS未初期化で postMessage が届かないため、pre-mount して可視のまま扱う。

#### 常時描画方式（pre-mount + 隠さない）

- 不透明サムネイルオーバーレイでプレイヤーを覆い、クリックでオーバーレイ除去+play()同期呼び出し
- **YouTube**: 同時プレイヤー制限で3個目以降が壊れる（postMessage origin不一致エラー多発）
- **Niconico**: pre-mount + 可視のまま、jsapi ハンドシェイク付き postMessage で `play` を送れば動作する（採用）

**結論**: 複数YouTubeプレイヤーの同時初期化は不可。ニコニコは jsapi ハンドシェイク（`jsapi=1&playerId` + `sourceConnectorType:1`）を付ければ postMessage 制御が動作する。

#### mount-on-click方式（クリック時にiframe生成）

- クリック→iframe生成→`autoplay`パラメータで再生
- **YouTube**: `autoplay:1`でブラウザのユーザーアクティベーション(5秒)内に再生開始。**動作する**
- **SoundCloud**: `auto_play=true` + Widget API `seekTo(ms)` on READY。**動作する**
- **Niconico**: pre-mount + jsapi postMessage(`play`)をクリックハンドラ内で送信。**動作する**（下記）

### ニコニコ固有の制約

- **jsapiハンドシェイクが必須**: embed URLに `jsapi=1&playerId=<id>` を付け、送信する全メッセージに `sourceConnectorType: 1` と同じ `playerId` を含めること。これを欠くと embed は postMessage を**黙って無視**する（エラーも出ない）。この2点を満たせば play / pause / seek と `loadComplete` / `playerStatusChange` / `playerMetadataChange` / `error` イベント受信すべて動作する（2026-07 実ブラウザで検証済み）
- **`playerStatusChange` は来る**: `playerStatus === 2` で再生中。字幕タイマーはここで起動する
- **`playerMetadataChange` で実 currentTime が取れる**: 約100〜270ms間隔でミリ秒精度の currentTime を受信。Date.now() 推定は不要
- **単位の罠**: URL `from` は秒(floor)、`seek` の `data.time` はミリ秒、受信 `currentTime` もミリ秒。アプリ内部は秒で統一し境界で変換する
- **autoplay policy**: `play` 送信は必ずユーザークリックのハンドラ内で行う。送信後3秒以内に `playerStatus=2` が来なければ「再生ボタンを押してください」の小トーストを出す（muted 開始はしない）
- **API は非公式**: 公式ドキュメントなし。将来壊れうるので `playerStatusChange` フォールバックは必須
- **embed失敗時**: `error` イベント時は `https://www.nicovideo.jp/watch/{videoId}?from={startSec-5}` へ逃がす
- **弾幕(コメント)の非表示**: `commentVisibilityChange` イベント送信で制御できる可能性あり（本実装のスコープ外）

### 現在の実装

| | YouTube | Niconico | SoundCloud |
|---|---|---|---|
| マウント方式 | mount-on-click | **pre-mount** (IntersectionObserver) | mount-on-click |
| API先読み | IFrame APIスクリプト(IO 400px) | iframe自体(IO 200px) | なし |
| 再生トリガー | `autoplay:1` (playerVars) | postMessage `play`（クリックハンドラ内） | `auto_play=true` (URL) |
| シーク | `start` playerVar | `from`(初回)+`seek`(ms) | `seekTo(ms)` on READY |
| 時間取得 | `getCurrentTime()` poll (100ms) | `playerMetadataChange`(実ms) | `PLAY_PROGRESS` イベント |
| 区間終了 | `pauseVideo()` | postMessage `pause`（iframe再マウントなし） | `widget.pause()` |
| スピナー | `!hasPlayed`の間表示 | 統一（Playボタンオーバーレイ） | `!hasPlayed`の間表示 |
| interaction overlay | `hasPlayed`後に表示 | ネイティブコントロール使用 | `hasPlayed`後に表示 |
| 字幕タイマー開始 | `onStateChange(PLAYING)` | `playerStatusChange(2)` | `PLAY` イベント |
| 字幕同期精度 | 高（実再生検出） | 高（実 currentTime 受信） | 高（実再生検出） |

### プラットフォーム別サポート状況（2026-12-30、Issue #17）

Issue #17 の実験（2026-12-30）で、YouTube 以外のタイミング合わせ再生について以下の結論が出た。

| プラットフォーム | タイミング合わせ再生 | 根拠・備考 |
|---|---|---|
| Niconico | **サポートする** | デスクトップで 2026-12-30 に検証済み: cue 開始−5s からの区間開始、字幕表示、区間終端+0.3s での自動停止を確認。上記 2026-07 の jsapi 検証とも一致する |
| SoundCloud | **サポートする** | デスクトップで 2026-12-30 に検証済み: 直接ウィジェットでも ear-sky プレビュー経由でも再生・字幕表示・自動停止を確認 |
| other（上記以外の任意 URL） | **サポートしない（できない）・投稿も受け付けない** | プレイヤー API が無く `currentTime` を取得する手段がないため、原理的にタイミング合わせ再生は不可能（下記）。kako が 2026-12-30 に「受け付けない」と決定し、#19 で実装済み |

- **Niconico のモバイル**: Muse の Android アプリ内ブラウザでは埋め込みが「メディアを再生できません」となり再生できない。これは環境側の制限と判断する（デスクトップでは同一実装が動作するため、実装の失敗ではない）。実機モバイルブラウザ（Safari / Chrome）での確認は未了で、Issue #17 の残件とする
- **SoundCloud の本番投稿**: 本番にある唯一の SoundCloud 投稿が再生できないのは、トラック自体がソース側で削除／非公開化されたためであり、プラットフォーム側の失敗ではない
- **SoundCloud の注視点**: 検証時にシーク／バッファ遅延が見えた（クリック 7 秒時点でウィジェット経過 0:06）。cue 末尾到達と自動停止の関係は引き続き注視する
- **カラオケ色 sweep の進行**: 両プラットフォームとも `currentTime` が実際に流れていることは、区間終端への到達で発火する自動停止から間接的に裏付けられる。しかし sweep の進行そのものは視覚的に捉えられていないため、検証済みとはしない（未確認の残件として明記する）

#### `other` の制限

`other` には埋め込みプレイヤーがない（`VideoSegment` は `hasPlayer = false` として cue を描画するのみ）。そのため `currentTime` は一切更新されず、タイミングに合わせた字幕表示・カラオケ色 sweep・区間自動停止はいずれも動作しない。これは実装の不具合ではなく、プレイヤー API を持たない任意 URL では原理的に実現できない制限である。

この扱いは 2026-12-30 に kako が「`other` の投稿は受け付けない」と決定し、Issue #19 で実装済み。投稿フォームは `other` と判定された時点で非対応メッセージ（対応プラットフォーム明記）を表示して先へ進めず、API も作成時に `unsupported platform` で拒否する（`CREATABLE_PLATFORMS`、共有定数 `src/shared/domain.ts`）。読み取り・表示経路はレガシー `other` データでも壊れないよう、`VALID_PLATFORMS` には `other` を残している（本番の `other` 投稿は 2026-12-30 時点で 0 件）。

### ニコニコの jsapi ハンドシェイク方式

1. **pre-mount**: IntersectionObserverでiframeを先にマウントし、`loadComplete` を先に受ける
2. **URL**: `https://embed.nicovideo.jp/watch/{videoId}?jsapi=1&playerId={id}&from={playStart秒}`。`playerId` はコンポーネントごとに一意（受信メッセージのフィルタに使う）。`allow="autoplay; fullscreen"`
3. **Playボタン**: 全プラットフォーム統一。pre-mount した iframe の上に Play ボタンをオーバーレイし、クリックハンドラ内で `seek`+`play` を送信
4. **再生検出**: `playerStatusChange(playerStatus===2)` 初検出で `onPlaying()`（字幕開始）
5. **時間同期**: `playerMetadataChange.currentTime/1000` を `onTimeUpdate` に渡す
6. **区間終了**: `currentTime/1000 >= endSec+POST_MARGIN` で `pause` 送信→`onSegmentEnd()`。iframe は再マウントしない
7. **error**: `error` イベント受信で `setError(true)`→フォールバックリンク表示

> 旧方式（〜session94）は「穴あきオーバーレイ + window.blur + activeElement 検出 + 1.2s補正 + nicoKey 再マウント」で、postMessage が効かないとの誤結論に基づいていた。真因は URL の jsapi ハンドシェイク欠落。詳細は git 履歴を参照。

## Header (position: fixed + ghost spacer)

The header uses `position: fixed`, and its space in flow is reserved by a **ghost spacer**: an invisible, `inert` copy of the expanded header chrome (Header + tab nav, `shrunk={false}`) rendered right after the fixed one. The ghost has the same layout in every locale/font/image state, so the reserved height equals the expanded header's height **by construction**.

History: the spacer used to be a div whose height was set by JS measuring the header. That failed in the field (2027-01-01): a measurement taken mid-transition (shrunk→expanded) froze the spacer at ~100px while the expanded header is ~258px, so the fixed header overlapped content and ate its taps; on scroll-restored loads the measurement could also never run (spacer 0). `position: sticky` is not an option either — it was tried and failed: height changes (shrink ↔ expand) cause scroll-position feedback loops (reserved flow space changes → document height changes → scroll anchoring adjusts scrollY → crosses threshold → re-toggles → oscillation).

- `useShrunk()` hook: shrink at scrollY > 32px, expand at scrollY < 12px (hysteresis), evaluated once on mount as well as on scroll (scroll-restored loads start in the right state). It also returns `requestShrink()`: jump actions (the "jump to new posts" button, the feed paginators, post-anchor landings) call it at tap time so the fold starts immediately, concurrent with the smooth scroll they trigger, instead of after the scroll crosses the threshold and a re-render lands. A 600ms guard stops a not-yet-scrolling page from instantly undoing the request, and a timer re-checks the scroll position when the guard lapses so the header can never stick shrunk at the top if the requested scroll never happens. Field history (2027-01-02): with the old 80px threshold + scroll-event-only trigger, the fold had not even started by the time the jump target slid under the still-expanded header (「スクロール量が十分で重なってるのにまだ折りたたみ開始してない」); measured trigger latency after crossing was 54ms (desktop) to 138ms (4× CPU throttle), plus the threshold wait itself
- Shrink/expand motion: all parts share one 300ms `--ease-premium` gesture (grid-rows collapse + opacity/translate/scale); both logo lockups stay mounted, and the shrunk lockup is the same neon sign, small — not the pre-sign icon+text row
- Background/blur/shadow for the shrunk state fade via the `focus-dim-chrome` transition list on the wrapper
- **Scroll targets land by the header's real shrunk height**: an invisible shrunk copy of the chrome (Header with `shrunk={true}`, plus the tab nav) sits absolutely positioned inside the ghost; a ResizeObserver publishes its height as the `--header-h-shrunk` CSS variable, and `.scroll-anchor` (index.css) gives scroll targets (`#new-posts`, post anchors) `scroll-margin-top: calc(var(--header-h-shrunk) + 12px)`. The previous hard-coded `scroll-mt-24` (96px) was less than the actual shrunk header (120px), so jumped-to headings settled 24px — and up to 70px with the Toast shift below — underneath the header. Regression-pinned by `scripts/check-header-jump.mjs` (CI)
- **Toast/PWA prompt stay `position: fixed`**: the `.bar-bg > *` content-layer rule excludes `.fixed` — it used to out-specify Tailwind's utility and demoted the Toast to in-flow `position: relative`, where its 46px sat between the ghost and `<main>`; when the toast auto-dismissed, all content below jumped up 46px, which could shove a just-landed heading under the header. The PWA install prompt had the same latent demotion

## Subtitle System

- **Multiple cues per post**: stored in `cues` table (migration 0004)
- **Type**: `SubtitleCue { text, originalText?, showAt, duration }`
- **Rendering**: `useLayoutEffect` (not useEffect) measures text width (canvas, in the element's own font) and auto-scales font size (base 1.875rem → floor 1.25rem, wraps beyond). The early return `if (!hasCues) return null` is placed AFTER the hooks to prevent React Error #310
- **Line breaking**: when a cue wraps, `src/lib/subtitleLines.ts` (`breakLines`) computes an optimal split over WORD UNITS — a unit is a run of characters ending at a phrase boundary (a space, or phrase punctuation 、。 which stays attached to its unit) and is never split (e.g. ラー油 in 「そばに　つゆ　ラー油」 stays on one line; kako's real-device reproduction, 2027-01-01). Balanced lines, no 1-character orphan line, basic kinsoku (the orphan/kinsoku rules are strong penalties — in a width-forced corner where no unit-respecting split satisfies everything, the breaker picks the least-bad option). A unit is split internally only when the unit alone is wider than the line (character-level DP fallback, `Intl.Segmenter` word boundaries preferred there). The same split drives layout and sweep, so they can never disagree
- **Layout/sweep agreement is structural**: every rendered line is a non-wrapping block (`whitespace-nowrap`), so the browser can never re-wrap a computed line into different lines on device. After each layout, `Subtitle.tsx` also measures the REAL rendered text widths in the DOM (Range rects) and, if a line overflows its box (device font wider than the canvas estimate), shrinks the font and recomputes the split until the DOM confirms the fit (bounded attempts)
- **Karaoke sweep**: `background-clip: text` with `background-position` driven by `currentTime`. 2% gradient band at the sweep edge for smooth transition. Single-line cues sweep the whole block as before; multi-line cues give each line its own gradient and progress sequentially by character share (`lineProgresses`) — line 2 does not start until line 1 is complete
- **Backdrop**: 1.5s fade-in before first cue (opacity ramp on background + blur)

## Spoiler/Reveal

- PostCard hides cue texts initially
- Reveal fires when playback reaches end of the LAST cue (not first)
- In preview mode (`preview=true`), revealed from the start
- Pre-margin: 5s before startSec. Post-margin: 0.3s after endSec

## Reaction System

- 12 curated emoji, user picks ONE per post
- Default: 🎵 auto-seeded on post creation (Reddit-style initial score)
- Server: `UNIQUE(post_id, ip_hash)` — PUT switches, DELETE removes
- Client: single `"ear-sky"` localStorage key stores `{ reactions: { postId: emoji } }` map

## Pickup Corner

- Monthly JSONs in `public/pickups/` (generated locally → git commit → deploy)
- Master (wine icon, blue) introduces songs → video plays → cue reveal triggers banter
- Share URL: `/share/${pick.postId}` (OGP-compatible). Native share passes `text: "#空耳"` (also on post cards); the clipboard fallback copies the URL only
- Cue fallback: synthesizes single cue from `misheardText/startSec/endSec` when `cues` is absent

## PostEditor

- Wizard flow: URL → song info (oEmbed auto-fill) → cues (DualRangeSlider) → about you
- Preview via `PostCard(preview=true)` — no direct player usage
- Delete key: pre-filled from unified storage, type=password
- Cue editing lives in `useCueEditor`; changing cue N's start auto-updates cue N-1's end
- Submit/preview payload construction lives in `usePostPayload`
- Form sections live under `src/components/post-editor/`; `PostEditor.tsx` orchestrates state, drafts, and submission

### Cue timing precision (#20)

- The editor quantises to **0.1s** (`src/lib/cueTiming.ts`); the DB/API/subtitle sweep already carry float seconds end-to-end, so the editor was the only bottleneck. `formatTime` stays whole-second for other surfaces; the editor uses `formatTimePrecise` and the (previously unused) `parseTime`, which now accepts `0:29.5`
- Drag-seek is wired end-to-end: `DualRangeSlider.onSeek` (throttled, definitive seek on release) → `SubtitleSection` → `PostEditor` → preview `VideoSegment`'s `PreviewPlayerControl` → each player's handle (`seekTo` added to SoundCloud/Niconico; YouTube already had it)
- In editor-preview mode `VideoSegment` owns segment-end detection exclusively (players suppress their own end handling via `suppressSegmentEnd`) and does **not** collapse at segment end — it pauses in place so a cue can be replayed or looped instantly without remounting the YouTube/SoundCloud iframes. Posted cards keep the collapse behaviour
- Duration: YouTube `getDuration` / SoundCloud `getDuration` are reported up from the preview player; Niconico exposes none and falls back to 300s. A zoomed slider window (±20s around the cue) raises drag resolution
- Platform differences are absorbed inside the same control slot at the same position: YouTube renders one button there (0.5x rate) and SoundCloud/Niconico render two (±0.1s pause-state frame-step) — a sanctioned content difference inside the shared slot, never platform-specific panels

## Regression Checks

- `npm run test:unit`: Hono API validation, platform/URL/time/cue rejection, curated reaction rejection, tag filtering, Niconico timestamped links
- `npm run check:mobile-overflow`: Playwright 390px smoke test for page-level horizontal overflow
- `npm run check:editor-ui`: Playwright editor workflow at 390px, including labels, draft load, cue add/remove, submit payload, and screenshot capture
- CI also runs `npm audit --audit-level=high`

## i18n

- English default, Japanese translation
- `useI18n()` hook, locale toggle in header (Globe icon, EN↔JA, persisted via unified storage)
- Decorative dashes replaced with CSS gradient lines (Header alias, PickupCorner closing, Footer)

## Service Worker

- `public/sw.js`: network-first with cache fallback for same-origin static assets. Skips waiting on install; `main.tsx` detects `controllerchange`/`updatefound`, shows an overlay (i18n `pwa.updateRestarting`), defers while an input is focused (max 60s), then reloads (2s fallback, 10s sessionStorage cooldown against loops)
  - The flow lives in `src/lib/pwaUpdateFlow.ts` (unit-tested); input focus is re-checked before overlay, before skipWaiting and before reload, and typing sends it back to defer (skipWaiting is never re-sent).
  - The `SKIP_WAITING` message handler in `sw.js` is only insurance in case install-time `skipWaiting()` is dropped later.
  - If an update is skipped by the 10s cooldown, the new SW may already control the page but the old JS keeps running until the next load (accepted behavior).
- **Must skip third-party origins** (`url.origin !== self.location.origin`) — otherwise Cloudflare analytics, YouTube CDN etc. cause "Failed to convert value to Response"
- API calls (`/api/`) are network-only
- Cache name includes build date for automatic invalidation

## Security

- Input validation: type/length/enum checks, URL protocol check (https/http only)
- Rate limiting: IP hash-based, 30s cooldown
- XSS prevention: OGP HTML escaping, URL protocol check
- CORS: production domains only
- Reaction dedup: server UNIQUE constraint + client unified storage (`"ear-sky"` key)

## Database Schema

### posts
| Column | Type | Notes |
|---|---|---|
| id | TEXT PK | UUID |
| video_url, platform, video_id | TEXT | Video source |
| start_sec, end_sec | REAL | Segment boundaries |
| misheard_text, original_text | TEXT | Cue text (legacy single-cue) |
| artist_name, song_title | TEXT | Song metadata |
| source_lang, target_lang | TEXT | Language pair |
| nickname, ip_hash, delete_key | TEXT | Poster info |
| era, comment | TEXT? | Optional metadata |
| play_count | INTEGER | DEFAULT 0 |
| created_at | TEXT | Timestamp |

### cues (migration 0004)
| Column | Type | Notes |
|---|---|---|
| post_id | TEXT FK CASCADE | Parent post |
| text, original_text | TEXT | Subtitle content |
| show_at, duration | REAL | Timing |
| sort_order | INTEGER | Display order |

### reactions (migration 0003, CASCADE via 0007)
UNIQUE(post_id, ip_hash). Columns: post_id FK, reaction_key (emoji), ip_hash.

### post_tags (migration 0006, CASCADE via 0007)
UNIQUE(post_id, tag). 10 valid tags: anime/game/vocaloid/movie/drama/cm/rock/pop/hiphop/metal.

## Design Theme

- Background: night-deep → bar-wall gradient + day-rotating Gemini images (7 webp)
- Accents: Neon Pink (#ff2d78), Neon Blue (#00d4ff), Neon Yellow (#ffe156)
- Text contrast: white/50+ for interactive (WCAG AA)
- Icon: Copilot cloud-cat-ear mascot
- `prefers-reduced-motion` supported
- Mobile: `100lvh` prevents address bar jitter
- Background readability & card surface (Issues #22/#24): the day-rotating
  background photo is treated so it never competes with text — `.bar-bg-image`
  uses `blur(8px) brightness(0.5) saturate(1.3)` with `scale(1.05)`, and its
  `::after` gradient overlay sits at 0.72 / 0.62 / 0.72 alpha. Each post card
  is a single bounded surface (PostCard's root `<article>`: `bg-bar-counter/55`
  + `backdrop-blur-md` + `border-white/10` + `rounded-xl` + shadow + `p-4`),
  and the share button lives inside that panel. Small secondary text has a
  floor of white/55 (artist/era/originalText/comment/meta/tags on cards, the
  feed counters and loading/empty lines, Pickup's small print); titles stay
  white/70 and misheard text white/90 so the hierarchy holds.
- Footer & background edge (Issue #24): the footer follows the family
  convention — no app name in the footer, and the bottom row is one small
  line in the content column with the visit counter on the LEFT and
  `v{BUILD_DATE}` on the RIGHT. The counter's unit ("views") is intentional
  radio/listener imagery and must not be "corrected" to the family wording.
  The QR code has NO background/plate behind it (kako, 2026-12-31): it keeps
  its original light-on-dark filter look (`invert sepia saturate-[5]
  hue-rotate-[170deg]`), lifted slightly (`opacity-60 brightness-125`, was
  `opacity-40`) so the code reads a bit brighter and stands out a little
  more. `.bar-bg-image` is oversized (`top: -5vh; height: 110lvh`) so the
  fixed background layer's bottom edge can never appear inside the viewport
  as a visible step behind the footer's last row.
- Sound motifs (Issue #24): the theme is DJ sound/voices flowing through the
  neon night. Shared components in `src/components/motifs/` — `WaveformDivider`
  (static pink×cyan waveform replacing the plain hairlines under the header
  subtitle, above the feed, and at the top of the footer), `EqualizerBars`
  (shown only while a post is playing; the one moving motif on list screens),
  `WaveformLoader` (replaces the generic spinner in VideoSegment). The EQ is
  driven by a dedicated `isPlaying` state in VideoSegment (players report
  pause/end via `onPaused`), so it hides the moment playback pauses or ends.
  Section headings carry one small note/speaker icon each (Mic on Pickup, Music2 on
  the feed, Speaker on Hall of Fame), an active subtitle cue gets a small ♪
  at its left edge, and the empty state has notes drifting around the icon.
  Guardrail: at most one moving + one quiet motif per screen; every motif
  animation freezes static under `prefers-reduced-motion`. Counting
  convention (confirmed in the PR #27 review): the guardrail is counted per
  motif kind in the viewport — the shared chrome (header/footer waveform
  hairlines, one heading icon per section) counts as the one quiet motif,
  and the playing card's EQ (or a loading card's WaveformLoader) is the one
  moving motif. Each placement replaces an existing divider/icon/spinner
  rather than adding a new decorative frame.
- Motion (Issue #24): all UI motion follows one standard — custom ease-out
  (`--ease-premium`, cubic-bezier(0.23, 1, 0.32, 1); never ease-in for UI),
  short durations (150–300ms), transform + opacity only, press feedback
  (`active:scale-[0.97]` on tabs / header buttons). The header shrink is a
  single synced gesture: header padding, the logo lockup (crossfade +
  scale between the neon sign and the compact row, height via the
  grid-rows technique), the alias/subtitle fold (opacity + translate +
  grid-rows), the glow fade and the background fade all share 300ms /
  `--ease-premium`. Tab panels enter with a 220ms fade + 6px rise
  (`.animate-tab-enter`). `prefers-reduced-motion` collapses every
  transition to ~0ms via the global block in index.css.
- Playback focus (Issue #24): while a post plays, everything else recedes
  so the viewer can concentrate on the video. `PlaybackFocusProvider`
  (`src/lib/playbackFocus.tsx`) holds the single playing card key;
  VideoSegment reports its live playing state via `onPlayingChange`
  (posted cards and pickup items only — never the editor preview). Other
  cards get `.focus-dim.is-dimmed` (opacity .38, brightness .6,
  saturate .55); the header chrome and footer recede more mildly
  (`.focus-dim-chrome`). This fade is an ambience change, not a UI state
  change, so it is the explicit exception to the snappy rules: focus-in
  takes ~1.6s, focus-out ~0.9s (kako, 2026-12-31). The playing card stays
  full-bright, no overlay is added (controls and scroll are never
  blocked), the EQ motif keeps animating on the playing card, and
  pause/end/unmount releases the focus cleanly. Under
  `prefers-reduced-motion` the switch is instant.
