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

  const isBusy = () => shouldContinueDeferring(deps.getActiveElement(), deferredMs);

  const deferAgain = (retry: () => void) => {
    deps.hideOverlay();
    deferredMs += DEFER_CHECK_INTERVAL_MS;
    if (retryPending) return;
    retryPending = true;
    deps.setTimeout(() => {
      retryPending = false;
      retry();
    }, DEFER_CHECK_INTERVAL_MS);
  };

  const attemptReload = () => {
    if (reloaded) return;
    if (isBusy()) {
      deferAgain(attemptReload);
      return;
    }
    deps.showOverlay();
    reloaded = true;
    deps.reload();
  };

  const triggerSkipWaiting = () => {
    if (isBusy()) {
      deferAgain(triggerSkipWaiting);
      return;
    }
    deps.showOverlay();
    if (!skipSent) {
      skipSent = true;
      deps.sendSkipWaiting();
    }
    // controllerchange が既に来ていても、こちらは fallback として reload 判定へ。
    deps.setTimeout(attemptReload, FALLBACK_RELOAD_MS);
  };

  const waitForIdle = () => {
    if (isBusy()) {
      deferAgain(waitForIdle);
      return;
    }
    deps.showOverlay();
    deps.setTimeout(triggerSkipWaiting, OVERLAY_DELAY_MS);
  };

  deps.onControllerChange(attemptReload);
  waitForIdle();
}
