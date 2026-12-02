// PWA 更新フロー本体（副作用は deps 経由で注入。単体テスト可能）。
import {
  DEFER_CHECK_INTERVAL_MS,
  FALLBACK_RELOAD_MS,
  OVERLAY_DELAY_MS,
  shouldContinueDeferring,
} from "./pwaUpdate";

export interface UpdateFlowDeps {
  getActiveElement: () => Element | null;
  showOverlay: () => void;
  hideOverlay: () => void;
  /** 待機中の SW に SKIP_WAITING を送る（最大1回だけ呼ばれる）。 */
  sendSkipWaiting: () => void;
  reload: () => void;
  /** 新SWが制御を握った時（controllerchange）のコールバックを登録する。 */
  onControllerChange: (cb: () => void) => void;
  setTimeout: (fn: () => void, ms: number) => unknown;
}

/**
 * overlay -> skipWaiting -> reload の各チェックポイント（idle判定後・skipWaiting直前・
 * reload直前）で入力中を再評価し、入力中なら overlay を隠して defer に戻る。
 * skipWaiting が既に送信済みなら再送しない。reload は一度だけ。
 */
export function runUpdateFlow(deps: UpdateFlowDeps): void {
  let deferredMs = 0;
  let skipSent = false;
  let reloaded = false;
  let retryPending = false;
  // overlay の猶予（OVERLAY_DELAY_MS）とskipWaiting送信が済み、reload 判定に入ったか。
  let reloadPhase = false;
  // defer 中に再試行する「現在のステップ」。連鎖は常に1本、deferredMs の加算も timer 1回につき1回。
  let step: () => void = () => {};

  const isBusy = () => shouldContinueDeferring(deps.getActiveElement(), deferredMs);

  const deferAgain = () => {
    deps.hideOverlay();
    if (retryPending) return; // 既に連鎖が走っている。deferredMs は二重に進めない。
    retryPending = true;
    deps.setTimeout(() => {
      retryPending = false;
      deferredMs += DEFER_CHECK_INTERVAL_MS;
      step();
    }, DEFER_CHECK_INTERVAL_MS);
  };

  const attemptReload = () => {
    if (reloaded) return;
    step = attemptReload;
    if (isBusy()) {
      deferAgain();
      return;
    }
    // overlay を出してから reloaded=true にする順序は意図どおり（reload 自体は同期的に走る）。
    deps.showOverlay();
    reloaded = true;
    deps.reload();
  };

  const triggerSkipWaiting = () => {
    step = triggerSkipWaiting;
    if (isBusy()) {
      deferAgain();
      return;
    }
    // 再 defer で hideOverlay されていた場合の再表示として必要。overlay ガードにより冪等。
    deps.showOverlay();
    if (!skipSent) {
      skipSent = true;
      deps.sendSkipWaiting();
    }
    reloadPhase = true;
    // controllerchange が既に来ていても、こちらは fallback として reload 判定へ。
    deps.setTimeout(attemptReload, FALLBACK_RELOAD_MS);
  };

  const waitForIdle = () => {
    step = waitForIdle;
    if (isBusy()) {
      deferAgain();
      return;
    }
    deps.showOverlay();
    deps.setTimeout(triggerSkipWaiting, OVERLAY_DELAY_MS);
  };

  // 注意: このリスナーは runUpdateFlow 内で登録されるため、フローを起動した controllerchange
  // 自体には反応しない。
  // sw.js の install 時自動 skipWaiting 経路では controllerchange は通常 overlay 猶予内
  // （reloadPhase 前）に来て下の判定で無視されるため、fallback（FALLBACK_RELOAD_MS、約3.5秒後）
  // が実質の主経路として reload を担う。
  // overlay の猶予・skipWaiting 送信前（reloadPhase 前）に来た controllerchange は無視する:
  // 即 reload して overlay の猶予（OVERLAY_DELAY_MS）を飛ばさないため。reload は後続の
  // fallback タイマーが同じ経路で行う。
  deps.onControllerChange(() => {
    if (!reloadPhase) return;
    attemptReload();
  });
  waitForIdle();
}
