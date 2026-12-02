// PWA 更新検知の純粋ロジック（判定のみ。DOM/SW/sessionStorage のI/Oは main.tsx 側）。

/** reloadループ防止のクールダウン（ミリ秒）。 */
export const UPDATE_COOLDOWN_MS = 10_000;

/** 直近のSW更新時刻（sessionStorage）を保持するキー。 */
export const SW_UPDATE_STORAGE_KEY = "ear-sky-sw-update-time";

/** defer判定のポーリング間隔（ミリ秒）。 */
export const DEFER_CHECK_INTERVAL_MS = 3_000;

/** 入力中が続いても強制的に更新を進めるまでの最大defer時間（ミリ秒）。 */
export const MAX_DEFER_MS = 60_000;

/** overlay を見せてから reload 準備に入るまでの猶予（ミリ秒）。 */
export const OVERLAY_DELAY_MS = 1_500;

/** controllerchange が来ない場合の fallback reload までの猶予（ミリ秒）。 */
export const FALLBACK_RELOAD_MS = 2_000;

/** 直近のクールダウン期間内に既に更新を適用済みか。未来時刻（時計の巻き戻し）は cooldown 無効扱い（永久に更新が止まるのを避ける）。 */
export function isUpdateCooldownActive(
  lastUpdatedAt: number | null,
  now: number,
  durationMs: number = UPDATE_COOLDOWN_MS
): boolean {
  if (lastUpdatedAt === null) return false;
  const elapsed = now - lastUpdatedAt;
  return elapsed >= 0 && elapsed < durationMs;
}

/** テキスト編集中（input/textarea/select/contentEditable）の要素か。 */
export function isEditingElement(el: Element | null): boolean {
  if (!el) return false;
  if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  return (el as HTMLElement).isContentEditable === true;
}

/** defer待機を続けるか。deferredMs が maxDeferMs に達したら強制的に進める。 */
export function shouldContinueDeferring(
  el: Element | null,
  deferredMs: number,
  maxDeferMs: number = MAX_DEFER_MS
): boolean {
  return isEditingElement(el) && deferredMs < maxDeferMs;
}

/** 更新フローを開始してよいか（進行中なら false。cooldown より先に評価する）。 */
export function canStartUpdateFlow(isApplying: boolean): boolean {
  return !isApplying;
}

/** sessionStorage の生値を時刻に変換（不正値は null）。 */
export function parseLastUpdatedAt(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}
