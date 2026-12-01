import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  classifyNotification,
  markAllRead,
  markRead,
  syncCoordinatorNotificationsFromServer,
  timeAgo,
  useCoordinatorNotificationSyncState,
  useNotifications,
} from "../store/notifications.js";
import { usePrefs } from "../store/prefs.js";
import { shouldPopupNotification } from "../store/notificationReads.js";
import { notifyPopup } from "../store/toast.js";
import { useNetworkStatus } from "../utils/network.js";
import { NotificationListSkeleton } from "./Skeletons.jsx";
import Icon from "./Icon.jsx";

const tones = {
  orange: "bg-[#fff0e7] text-[#d9482b]",
  purple: "bg-[#f2ecff] text-[#8258c7]",
  blue: "bg-[#eaf3ff] text-[#4285c5]",
  green: "bg-[#eaf8ef] text-[#29945a]",
  red: "bg-[#fff0f0] text-[#d94747]",
  amber: "bg-[#fef3c7] text-[#b45309]",
};

const tabs = [
  { key: "all", label: "All" },
  { key: "rider", label: "Riders" },
  { key: "seller", label: "Sellers" },
];

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("all");
  const wrapRef = useRef(null);
  const seenIdsRef = useRef(null);
  const navigate = useNavigate();
  const rawNotifications = useNotifications();
  const syncState = useCoordinatorNotificationSyncState();
  const { online } = useNetworkStatus();
  const prefs = usePrefs();
  const isInitialLoading = online && syncState.syncing && rawNotifications.length === 0;

  useEffect(() => {
    syncCoordinatorNotificationsFromServer();
    const timer = setInterval(syncCoordinatorNotificationsFromServer, 15000);
    const onFocus = () => syncCoordinatorNotificationsFromServer();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const bellEnabled = prefs.notificationsEnabled !== false && prefs.inAppNotifications !== false;

  const notifications = useMemo(() => {
    return rawNotifications.filter((n) => {
      const cat = classifyNotification(n);
      if (cat === "announcements") return prefs.notifyAnnouncements !== false;
      if (cat === "messages") return prefs.notifyMessages !== false;
      if (cat === "verification") return prefs.notifyVerification !== false;
      return prefs.notifyParcel !== false;
    });
  }, [rawNotifications, prefs.notifyAnnouncements, prefs.notifyMessages, prefs.notifyVerification, prefs.notifyParcel]);

  useEffect(() => {
    const ids = new Set(notifications.map((n) => n.id));
    if (seenIdsRef.current === null) {
      seenIdsRef.current = ids;
      return;
    }
    const fresh = notifications.filter((n) => !n.read && !seenIdsRef.current.has(n.id) && shouldPopupNotification(n));
    seenIdsRef.current = ids;
    if (fresh.length > 0) {
      const n = fresh[0];
      const cat = classifyNotification(n);
      const isDup = n.type === "DUPLICATE_CLAIM_WARNING";
      notifyPopup({
        title: n.title,
        message: n.text,
        icon: n.icon || "bell",
        to: n.to || "/notifications",
        category: cat,
        ...(isDup
          ? {
              tone: "warning",
              actionLabel: "See Messages",
              actionTo: "/messages",
              durationMs: 8000,
            }
          : {}),
      });
    }
  }, [notifications]);

  const unread = bellEnabled ? notifications.filter((n) => !n.read).length : 0;
  const list = useMemo(() => {
    if (tab === "all") return notifications;
    return notifications.filter((n) => n.kind === tab || n.reporterRole === tab);
  }, [notifications, tab]);

  // isara kapag nag-click sa labas o Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e) => !wrapRef.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const openItem = (n) => {
    markRead(n.id);
    if (n.to) {
      setOpen(false);
      navigate(n.to);
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title="Notifications"
        aria-label="Notifications"
        aria-expanded={open}
        className={`relative w-[40px] h-[40px] max-[480px]:w-9 max-[480px]:h-9 shrink-0 rounded-full hover:text-brand ${
          open ? "bg-brand-soft text-brand dark:bg-night-line" : "bg-[#f5f5f5] text-[#555] dark:bg-night-line dark:text-[#d1c9c2]"
        }`}
      >
        <Icon name="bell" />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-brand text-white text-[10px] font-bold flex items-center justify-center">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-[50px] z-[1500] w-[380px] max-w-[calc(100vw-24px)] overflow-hidden rounded-xl border border-[#e2e8f0] bg-white shadow-[0_18px_46px_rgba(15,23,42,.16)] animate-popup dark:border-night-line dark:bg-night-panel max-[600px]:fixed max-[600px]:left-3 max-[600px]:right-3 max-[600px]:top-[62px] max-[600px]:w-auto max-[600px]:max-w-none">
          <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5">
            <div className="flex items-center gap-2">
              <h3 className="text-[15px] font-bold">Notifications</h3>
              {unread > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#fff0e7] text-brand text-[10px] font-bold">{unread} new</span>
              )}
            </div>
            <button
              onClick={markAllRead}
              disabled={unread === 0}
              className="text-[12px] font-semibold text-brand hover:underline disabled:text-[#bbb] disabled:no-underline"
            >
              Mark all as read
            </button>
          </div>

          <div className="flex gap-1.5 px-4 pb-2.5">
            {tabs.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition ${
                  tab === t.key
                    ? "bg-brand text-white"
                    : "bg-[#f5f5f5] text-[#777] hover:bg-[#ffe9dc] hover:text-brand dark:bg-night-line dark:text-[#d1c9c2]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="max-h-[360px] overflow-y-auto border-t border-[#f1f1f1] dark:border-night-line">
            {!bellEnabled ? (
              <div className="px-5 py-9 text-center text-[12.5px] text-[#888]">
                <Icon name="bell-off" className="mb-2 block text-[22px] text-[#bbb]" />
                In-App Notifications in the header bell are turned off. Existing history is preserved.
              </div>
            ) : isInitialLoading ? (
              <NotificationListSkeleton count={4} compact />
            ) : list.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center text-[12px] text-[#aaa]">
                <Icon name={online ? "bell-off" : "wifi-off"} className="text-[22px]" />
                <span>{online ? "No notifications here yet." : "You're offline. Notifications will refresh when reconnected."}</span>
              </div>
            ) : (
              list.map((n) => {
                const isDup = n.type === "DUPLICATE_CLAIM_WARNING";
                return (
                <div
                  key={n.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openItem(n)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openItem(n);
                    }
                  }}
                  className={`w-full cursor-pointer flex items-start gap-3 px-4 py-3 text-left border-b border-[#f6f6f6] hover:bg-[#fff7f2] dark:border-night-line dark:hover:bg-night-line ${
                    isDup
                      ? "bg-red-50/75 border-l-4 border-l-red-500 dark:bg-red-950/25"
                      : n.read
                      ? ""
                      : "bg-[#fffaf7] dark:bg-night-head"
                  }`}
                >
                  <span
                    className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-[14px] ${
                      tones[n.tone] || tones.orange
                    }`}
                  >
                    <Icon name={n.icon} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <strong className="text-[13px] leading-snug">{n.title}</strong>
                      {isDup && (
                        <span className="rounded-full bg-red-100 px-1.5 py-0.5 text-[9.5px] font-extrabold uppercase text-red-700">
                          Warning
                        </span>
                      )}
                      {isDup && n.attemptCount > 1 && (
                        <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9.5px] font-extrabold text-amber-800">
                          {n.attemptCount}×
                        </span>
                      )}
                    </span>
                    <span className={`block mt-0.5 text-[12px] text-[#888] ${isDup ? "line-clamp-2 whitespace-normal" : "truncate"}`}>
                      {n.text}
                    </span>
                    <span className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                      <small className="text-[11px] text-[#aaa]">{timeAgo(n.ts)}</small>
                      {isDup && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            markRead(n.id);
                            setOpen(false);
                            navigate("/messages");
                          }}
                          className="inline-flex items-center gap-1 rounded-md bg-brand px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-brand-dark"
                        >
                          <Icon name="message-circle" className="text-[11px]" />
                          <span>See Messages</span>
                        </button>
                      )}
                    </span>
                  </span>
                  {!n.read && (
                    <span className="mt-1.5 w-2 h-2 shrink-0 rounded-full bg-brand" />
                  )}
                </div>
                );
              })
            )}
          </div>

          <button
            onClick={() => {
              setOpen(false);
              navigate("/notifications");
            }}
            className="w-full py-3 text-[12px] font-bold text-brand border-t border-[#f1f1f1] hover:bg-[#fff7f2] dark:border-night-line dark:hover:bg-night-line"
          >
            View all notifications <Icon name="arrow-right" className="ml-1" />
          </button>
        </div>
      )}
    </div>
  );
}
