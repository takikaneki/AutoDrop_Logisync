import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Topbar from "../components/Topbar.jsx";
import { EmptyState } from "../components/ui.jsx";
import { btnGhost, panel } from "../components/styles.js";
import FailedDeliveryReview from "../components/delivery/FailedDeliveryReview.jsx";
import {
  markAllRead,
  markRead,
  syncCoordinatorNotificationsFromServer,
  timeAgo,
  useCoordinatorNotificationSyncState,
  useNotifications,
} from "../store/notifications.js";
import { useNetworkStatus, useReconnectRefresh } from "../utils/network.js";
import {
  CachedDataNotice,
  NotificationListSkeleton,
  OfflineState,
} from "../components/Skeletons.jsx";
import Icon from "../components/Icon.jsx";
import Pagination from "../components/Pagination.jsx";

const PAGE_SIZE = 10;

const tones = {
  orange: "bg-[#fff0e7] text-[#d9482b]",
  amber: "bg-[#fef3c7] text-[#b45309]",
  purple: "bg-[#f2ecff] text-[#8258c7]",
  blue: "bg-[#eaf3ff] text-[#4285c5]",
  green: "bg-[#eaf8ef] text-[#29945a]",
  red: "bg-[#fff0f0] text-[#d94747]",
};
const tabs = [
  ["all", "All"],
  ["duplicate_claims", "Duplicate Alerts"],
  ["unread", "Unread"],
  ["rescheduled", "Rescheduled"],
  ["return_to_hub", "Return to Hub"],
  ["delivery", "Deliveries"],
  ["parcel", "Parcels"],
  ["system", "System"],
];

function compactNotifText(text = "") {
  return String(text || "")
    .replace(/\s*\(\[object Object\]\)/g, "")
    .replace(/remained undelivered after the \d+-day rescheduling limit and must be returned to the hub\.?/i, "Attempt limit reached · Return to Hub")
    .replace(/reached the \d+-attempt limit and must be returned to the hub\.?/i, "Attempt limit reached · Return to Hub")
    .trim();
}

export default function Notifications() {
  const items = useNotifications();
  const syncState = useCoordinatorNotificationSyncState();
  const { online } = useNetworkStatus();
  const navigate = useNavigate();
  const [tab, setTab] = useState("all");
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage(1);
  }, [tab]);

  useEffect(() => {
    syncCoordinatorNotificationsFromServer();
  }, []);
  useReconnectRefresh(syncCoordinatorNotificationsFromServer);

  const loading = online && syncState.syncing && items.length === 0;
  const offlineEmpty = !online && items.length === 0 && !syncState.syncedOnce;
  const showCachedNotice = !online && items.length > 0;
  const unread = items.filter((n) => !n.read).length;

  const list = useMemo(() => {
    if (tab === "all") return items;
    if (tab === "duplicate_claims") {
      return items.filter((n) => n.type === "DUPLICATE_CLAIM_WARNING");
    }
    if (tab === "unread") return items.filter((n) => !n.read);
    if (tab === "rescheduled") {
      return items.filter((n) => /reschedul/i.test(`${n.title || ""} ${n.text || ""}`));
    }
    if (tab === "return_to_hub") {
      return items.filter((n) => /return to hub/i.test(`${n.title || ""} ${n.text || ""}`));
    }
    if (tab === "delivery") {
      return items.filter(
        (n) =>
          n.kind === "delivery" ||
          n.kind === "rider" ||
          /deliver|reschedul|return to hub|rider/i.test(`${n.title || ""} ${n.text || ""}`)
      );
    }
    if (tab === "parcel") {
      return items.filter(
        (n) =>
          n.kind === "parcel" ||
          n.category === "parcel" ||
          n.category === "verification" ||
          /parcel|video|verif/i.test(`${n.title || ""} ${n.text || ""}`)
      );
    }
    if (tab === "system") {
      return items.filter(
        (n) =>
          n.kind === "system" ||
          n.category === "messages" ||
          n.category === "announcements"
      );
    }
    return items.filter((n) => n.kind === tab);
  }, [items, tab]);

  return (
    <>
      <Topbar title="Notifications" subtitle={unread ? `You have ${unread} unread notification${unread > 1 ? "s" : ""}.` : "You're all caught up."} />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2 flex-wrap">
          {tabs.map(([k, l]) => {
            const active = tab === k;
            return (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={`px-3.5 py-2 rounded-lg text-[13px] font-semibold transition ${
                  active
                    ? "bg-brand text-white shadow-xs"
                    : "bg-white border border-[#e5e8ee] text-[#64748b] hover:border-brand hover:text-brand dark:bg-night-panel dark:border-night-line dark:text-[#d1c9c2]"
                }`}
              >
                {l}
                {k === "unread" && unread > 0 ? ` (${unread})` : ""}
              </button>
            );
          })}
        </div>
        <button onClick={markAllRead} disabled={!unread} className={`${btnGhost} !py-2 disabled:opacity-50`}>
          <Icon name="check-check" /> Mark all as read
        </button>
      </div>

      {/* Rescheduled & Return-to-Hub review panel (only shown under their dedicated filter tabs) */}
      {(tab === "rescheduled" || tab === "return_to_hub") && <FailedDeliveryReview mode={tab} />}

      {showCachedNotice && <CachedDataNotice updatedAt={syncState.lastSyncedAt} />}

      <section className={`${panel} min-[821px]:h-[calc(100dvh-195px)] min-[821px]:min-h-[480px] max-[820px]:min-h-[260px] max-[820px]:max-h-[calc(100dvh-220px)] overflow-y-auto`}>
        {loading ? (
          <NotificationListSkeleton count={6} />
        ) : offlineEmpty ? (
          <div className="p-6">
            <OfflineState
              title="Notifications unavailable offline"
              text="Reconnect to fetch your latest hub alerts."
              onRetry={syncCoordinatorNotificationsFromServer}
            />
          </div>
        ) : list.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <EmptyState icon="bell-off" title="No notifications here" />
          </div>
        ) : (
          list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((n) => {
            const isDup = n.type === "DUPLICATE_CLAIM_WARNING";
            return (
            <div
              key={n.id}
              role="button"
              tabIndex={0}
              onClick={() => { markRead(n.id); if (n.to) navigate(n.to); }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  markRead(n.id);
                  if (n.to) navigate(n.to);
                }
              }}
              className={`w-full cursor-pointer flex items-start gap-4 px-5 py-3.5 text-left border-b border-[#edf0f4] last:border-0 hover:bg-[#fff7f2] dark:border-night-line dark:hover:bg-night-head ${
                isDup
                  ? "bg-red-50/70 border-l-4 border-l-red-500 dark:bg-red-950/20"
                  : n.read
                  ? ""
                  : "bg-[#fffaf7] dark:bg-night-head/60"
              }`}
            >
              <span
                className={`mt-0.5 w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-[14px] ${
                  tones[n.tone] || tones.orange
                }`}
              >
                <Icon name={n.icon} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <strong className="truncate text-[14px]">{n.title}</strong>
                    {isDup && (
                      <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-red-700 dark:bg-red-950/60 dark:text-red-300">
                        Warning
                      </span>
                    )}
                    {isDup && n.attemptCount > 1 && (
                      <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                        {n.attemptCount}×
                      </span>
                    )}
                  </span>
                  <small className="shrink-0 text-[11.5px] text-[#94a3b8]">{timeAgo(n.ts)}</small>
                </span>
                <span className={`block text-[12.5px] mt-0.5 text-[#64748b] dark:text-[#b8b0a8] ${isDup ? "whitespace-normal" : "truncate"}`}>
                  {isDup ? n.text : compactNotifText(n.text)}
                </span>
                {isDup && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        markRead(n.id);
                        navigate("/messages");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-[12px] font-bold text-white shadow-xs transition hover:bg-brand-dark"
                    >
                      <Icon name="message-circle" className="text-[13px]" />
                      <span>See Messages</span>
                    </button>
                  </div>
                )}
              </span>
              {!n.read && (
                <span className="mt-1.5 w-2.5 h-2.5 rounded-full shrink-0 bg-brand" aria-label="Unread" />
              )}
            </div>
            );
          })
        )}
      </section>
      <Pagination page={page} pageSize={PAGE_SIZE} total={list.length} onPage={setPage} />
    </>
  );
}
