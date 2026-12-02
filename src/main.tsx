import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { getLocale, getMessages } from "./i18n";
import {
  DEFER_CHECK_INTERVAL_MS,
  FALLBACK_RELOAD_MS,
  OVERLAY_DELAY_MS,
  SW_UPDATE_STORAGE_KEY,
  canStartUpdateFlow,
  isUpdateCooldownActive,
  parseLastUpdatedAt,
  shouldContinueDeferring,
} from "./lib/pwaUpdate";
import "./index.css";

// Set initial html lang attribute
document.documentElement.lang = getLocale();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// Service Worker registration + update flow.
// sw.js calls skipWaiting() on install, so a new version takes control by itself and
// fires `controllerchange`. We turn that into a visible, safe restart:
// overlay -> (defer while typing) -> reload, with a cooldown against reload loops.
let applying = false;

function startUpdateFlow(registration: ServiceWorkerRegistration | undefined) {
  if (!canStartUpdateFlow(applying)) return;
  if (isUpdateCooldownActive(parseLastUpdatedAt(sessionStorage.getItem(SW_UPDATE_STORAGE_KEY)), Date.now())) {
    console.info("SW update skipped (cooldown)");
    return;
  }
  applying = true;
  // Record before deferring so repeated triggers during defer are ignored.
  sessionStorage.setItem(SW_UPDATE_STORAGE_KEY, String(Date.now()));

  let deferredMs = 0;
  let overlay: HTMLDivElement | null = null;
  let reloaded = false;

  const showOverlay = () => {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.setAttribute("role", "status");
    overlay.style.cssText =
      "position:fixed;inset:0;background:rgba(0,0,0,0.8);display:flex;align-items:center;justify-content:center;z-index:99999;";
    const message = document.createElement("div");
    message.style.cssText =
      "color:#fff;font-size:0.9rem;text-align:center;padding:1.5rem 2rem;background:rgba(255,255,255,0.1);border-radius:8px;";
    message.textContent = getMessages().pwa.updateRestarting;
    overlay.appendChild(message);
    document.body.appendChild(overlay);
  };

  const reloadOnce = () => {
    if (reloaded) return;
    reloaded = true;
    window.location.reload();
  };

  const waitForIdle = () => {
    if (shouldContinueDeferring(document.activeElement, deferredMs)) {
      deferredMs += DEFER_CHECK_INTERVAL_MS;
      setTimeout(waitForIdle, DEFER_CHECK_INTERVAL_MS);
      return;
    }
    showOverlay();
    setTimeout(() => {
      // Ask a still-waiting worker to activate (no-op when already active), then reload.
      // controllerchange has normally already fired; the timer is the fallback reload.
      registration?.waiting?.postMessage({ type: "SKIP_WAITING" });
      setTimeout(reloadOnce, FALLBACK_RELOAD_MS);
    }, OVERLAY_DELAY_MS);
  };

  waitForIdle();
}

if ("serviceWorker" in navigator) {
  // Only treat controller changes as updates when a worker already controlled this page
  // (first install also triggers controllerchange via clients.claim()).
  const hadController = !!navigator.serviceWorker.controller;
  let registration: ServiceWorkerRegistration | undefined;

  if (hadController) {
    navigator.serviceWorker.addEventListener("controllerchange", () => startUpdateFlow(registration));
  }

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        registration = reg;
        reg.addEventListener("updatefound", () => {
          const worker = reg.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              startUpdateFlow(reg);
            }
          });
        });
        // Check for a new version on launch.
        return reg.update();
      })
      .catch(() => {
        /* ignore (offline etc.) */
      });
  });
}
