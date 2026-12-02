import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Topbar from "../../components/Topbar.jsx";
import AnnouncementsPanel from "../../components/AnnouncementsPanel.jsx";
import { EmptyState } from "../../components/ui.jsx";
import { btnGhost, panel } from "../../components/styles.js";
import useBase from "../../hooks/useBase.js";
import { timeAgo } from "../../store/notifications.js";
import { markAllPortalRead, markPortalRead, usePortalNotifications } from "../../store/portalNotifications.js";
import { useNetworkStatus } from "../../utils/network.js";
import {
  CachedDataNotice,
  NotificationListSkeleton,
  OfflineState,
} from "../../components/Skeletons.jsx";
import Icon from "../../components/Icon.jsx";
import Pagination from "../../components/Pagination.jsx";

const PAGE_SIZE = 10;

const tones = {
  orange: "bg-[#fff0e7] text-[#d9482b]",
  purple: "bg-[#f2ecff] text-[#8258c7]",
  blue: "bg-[#eaf3ff] text-[#4285c5]",
  green: "bg-[#eaf8ef] text-[#29945a]",
  red: "bg-[#fff0f0] text-[#d94747]",
};

// Iisang pahina para sa Notifications at Announcements ng Seller/Rider (parehong data ng bell sa header).
// Ang announcements ng Coordinator ay nasa pinakaitaas at may ibang kulay; ang regular na notifications ay nasa ilalim.
export default function PortalNotifications() {
  const role = useBase().slice(1);
  const navigate = useNavigate();
  const { online } = useNetworkStatus();
  const { items, announcements, notifications, unread, loading, syncedOnce, lastSyncedAt, reload } = usePortalNotifications(role);
  const [tab, setTab] = useState("all");
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [tab]);

  // Redirected here from the bell / a push alert = announcements were viewed.
  // Mark the visible unread announcements as read after a short moment so they never re-alert.
  useEffect(() => {
    if (!syncedOnce) return undefined;
    const unreadIds = announcements.filter((a) => !a.read).map((a) => a.id);
    if (!unreadIds.length) return undefined;
    const t = setTimeout(() => markAllPortalRead(unreadIds), 2500);
    return () => clearTimeout(t);
  }, [announcements, syncedOnce]);
  const offlineEmpty = !online && items.length === 0 && !syncedOnce;
  const showCachedNotice = !online && items.length > 0;

  const tabs = [
    ["all", "All"],
    ["unread", "Unread"],
    ["message", "Messages"],
    ["parcel", "Parcels"],
  ];
  const list = useMemo(
    () => (tab === "all" ? notifications : tab === "unread" ? notifications.filter((n) => !n.read) : notifications.filter((n) => n.kind === tab)),
    [notifications, tab]
  );

  return (
    <>
      <Topbar title="Notifications" subtitle={unread ? `You have ${unread} unread update${unread > 1 ? "s" : ""}, including announcements.` : "You're all caught up."} />

      {showCachedNotice && <CachedDataNotice updatedAt={lastSyncedAt} />}

      {/* ANNOUNCEMENTS NG COORDINATOR (laging nasa itaas) */}
      <AnnouncementsPanel
        items={announcements}
        onOpen={(a) => markPortalRead(a.id)}
        onMarkAll={(list) => markAllPortalRead(list.map((a) => a.id))}
      />

      {/* REGULAR NA NOTIFICATIONS */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map(([k, l]) => (
            <button
              key={k}
              onClick={() => setTab(k)}
              className={`rounded-lg px-3.5 py-2 text-[13px] font-semibold transition ${tab === k ? "bg-brand text-white shadow-xs" : "border border-[#e5e8ee] bg-white text-[#64748b] hover:border-brand hover:text-brand dark:border-night-line dark:bg-night-panel dark:text-[#d1c9c2]"}`}
            >
              {l}{k === "unread" && notifications.filter((n) => !n.read).length > 0 ? ` (${notifications.filter((n) => !n.read).length})` : ""}
            </button>
          ))}
        </div>
        <button onClick={() => markAllPortalRead(items.map((n) => n.id))} disabled={!unread} className={`${btnGhost} !py-2 disabled:opacity-50`}>
          <Icon name="check-check" /> Mark all as read
        </button>
      </div>

      <section className={`${panel} min-[821px]:h-[calc(100dvh-195px)] min-[821px]:min-h-[480px] max-[820px]:min-h-[260px] max-[820px]:max-h-[calc(100dvh-220px)] overflow-y-auto`}>
        {loading ? (
          <NotificationListSkeleton count={6} />
        ) : offlineEmpty ? (
          <div className="p-6">
            <OfflineState
              title="Notifications unavailable offline"
              text="Reconnect to the internet to check for new updates and announcements."
              onRetry={reload}
            />
          </div>
        ) : list.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <EmptyState icon="bell-off" title="No notifications here" />
          </div>
        ) : (
          list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((n) => (
            <button
              key={n.id}
              onClick={() => { markPortalRead(n.id); if (n.to) navigate(n.to); }}
              className={`flex w-full items-center gap-4 border-b border-[#edf0f4] px-5 py-3.5 text-left last:border-0 hover:bg-[#fff7f2] dark:border-night-line dark:hover:bg-night-head ${
                n.read ? "" : "bg-[#fffaf7] dark:bg-night-head/60"
              }`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[14px] ${
                  tones[n.tone] || tones.orange
                }`}
              >
                <Icon name={n.icon} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <strong className="truncate text-[14px]">{n.title}</strong>
                  <small className="shrink-0 text-[11.5px] text-[#94a3b8]">{timeAgo(n.ts)}</small>
                </span>
                <span className="mt-0.5 block truncate text-[12.5px] text-[#64748b] dark:text-[#b8b0a8]">{n.text}</span>
              </span>
              {!n.read && (
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-brand" aria-label="Unread" />
              )}
            </button>
          ))
        )}
      </section>
      <Pagination page={page} pageSize={PAGE_SIZE} total={list.length} onPage={setPage} />
    </>
  );
}
