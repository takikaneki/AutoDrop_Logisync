import { useEffect, useState } from "react";
import { api, getRole } from "../../api.js";
import { enableDesktopWebPush, inspectPushState } from "../../utils/webPush.js";
import { toast } from "../../store/toast.js";
import Icon from "../Icon.jsx";

const DISMISS_KEY = "logisync_coord_push_prompt_dismissed_v1";

/**
 * Post-login Coordinator Web Push permission prompt.
 * Never runs on unauthenticated page load; explains why permission is helpful
 * and lets the Coordinator opt in or dismiss cleanly.
 */
export default function CoordinatorPushPrompt() {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    if (getRole() !== "coordinator") return undefined;

    try {
      if (sessionStorage.getItem(DISMISS_KEY) === "1") return undefined;
    } catch {
      /* ignore */
    }

    (async () => {
      try {
        const state = await inspectPushState();
        if (!active || !state.supported || state.subscribed || state.permission !== "default") {
          return;
        }
        const vapid = await api("/notifications/push/vapid-public-key").catch(() => null);
        if (!active || !vapid?.configured) return;
        setVisible(true);
      } catch {
        /* non-fatal */
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* ignore */
    }
    setVisible(false);
  };

  const handleEnable = async () => {
    setBusy(true);
    try {
      const res = await enableDesktopWebPush();
      if (res?.ok) {
        toast("Duplicate claim browser alerts enabled.");
        setVisible(false);
      } else if (res?.reason === "denied") {
        toast("Browser notifications are blocked. You will still receive in-app alerts.", "info");
        dismiss();
      } else {
        dismiss();
      }
    } catch (err) {
      toast(err?.message || "Could not enable browser alerts. In-app alerts remain active.", "error");
      dismiss();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="region"
      aria-label="Enable browser alerts"
      className="mx-auto mb-4 flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-[13px] text-amber-950 shadow-xs dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-100 print:hidden"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
          <Icon name="bell" className="text-[16px]" />
        </span>
        <div className="min-w-0">
          <p className="font-bold leading-snug">Enable instant Duplicate Claim browser alerts?</p>
          <p className="text-[12px] text-amber-800/85 dark:text-amber-200/80">
            Get real-time browser notifications whenever a Seller scans an already-registered transaction number. In-app alerts stay active either way.
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={dismiss}
          disabled={busy}
          className="rounded-xl border border-amber-300/80 bg-white/80 px-3 py-1.5 text-[12px] font-bold text-amber-900 transition hover:bg-white dark:border-amber-500/30 dark:bg-transparent dark:text-amber-200"
        >
          Not now
        </button>
        <button
          type="button"
          onClick={handleEnable}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3.5 py-1.5 text-[12px] font-bold text-white shadow-xs transition hover:bg-brand-dark disabled:opacity-60"
        >
          <Icon name={busy ? "loader-2" : "bell"} className={busy ? "animate-spin text-[12px]" : "text-[12px]"} />
          <span>{busy ? "Enabling..." : "Enable Alerts"}</span>
        </button>
      </div>
    </div>
  );
}
