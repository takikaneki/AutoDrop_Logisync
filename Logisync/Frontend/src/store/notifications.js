import { createStore } from "./createStore.js";
import { api, getRole, getUser } from "../api.js";
import { listMessages } from "../services/messageService.js";
import { isOnline } from "../utils/network.js";
import { isNotifRead, markNotifsRead, syncNotifReads } from "./notificationReads.js";

// Notifications ng Coordinator (local + live backend sync for parcels & messages).
// Ang Coordinator ang gumagawa ng announcements kaya HINDI dapat nagno-notif sa sarili niya ang announcements.
function purgeSelfAnnouncements(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((n) => {
    if (!n) return false;
    const title = String(n.title || "").trim().toLowerCase();
    if (n.kind === "announcement" || n.category === "announcements") return false;
    if (title.startsWith("announcement sent:")) return false;
    // Purge any stale cached emergency/complaint notifications
    if (
      n.kind === "emergency" ||
      n.category === "emergency" ||
      n.kind === "complaint" ||
      String(n.id || "").startsWith("emergency:") ||
      String(n.to || "").startsWith("/emergency-reports") ||
      String(n.to || "").includes("/report-emergency")
    ) {
      return false;
    }
    return true;
  });
}

const store = createStore([], "pt-notifications");

if (Array.isArray(store.get())) {
  const cleaned = purgeSelfAnnouncements(store.get());
  if (cleaned.length !== store.get().length) {
    store.set(cleaned);
  }
}

export const useNotifications = () => purgeSelfAnnouncements(store.use());

export const markRead = (id) => {
  markNotifsRead([id]);
  store.set((l) => purgeSelfAnnouncements(l).map((n) => (n.id === id ? { ...n, read: true } : n)));
  if (typeof id === "string" && id.startsWith("dup-claim:")) {
    const alertId = id.slice("dup-claim:".length);
    if (alertId) {
      api(`/notifications/duplicate-claims/${encodeURIComponent(alertId)}/read`, {
        method: "PATCH",
      }).catch(() => {});
    }
  }
};

export const markAllRead = () => {
  const current = purgeSelfAnnouncements(store.get());
  markNotifsRead(current.map((n) => n.id));
  current.forEach((n) => {
    if (!n.read && typeof n.id === "string" && n.id.startsWith("dup-claim:")) {
      const alertId = n.id.slice("dup-claim:".length);
      if (alertId) {
        api(`/notifications/duplicate-claims/${encodeURIComponent(alertId)}/read`, {
          method: "PATCH",
        }).catch(() => {});
      }
    }
  });
  store.set((l) => purgeSelfAnnouncements(l).map((n) => ({ ...n, read: true })));
};

export function addNotification(n) {
  if (!n) return;
  const title = String(n.title || "").trim().toLowerCase();
  if (n.kind === "announcement" || n.category === "announcements" || title.startsWith("announcement sent:")) {
    return;
  }
  store.set((l) => {
    const cleaned = purgeSelfAnnouncements(l);
    const id = n.id || `n${Date.now()}`;
    if (n.id && cleaned.some((x) => x.id === n.id)) return cleaned;
    return [{ id, read: false, ts: Date.now(), ...n }, ...cleaned];
  });
}

let syncing = false;
const notifSyncStore = createStore({ syncing: false, syncedOnce: false, lastSyncedAt: null });
export const useCoordinatorNotificationSyncState = () => notifSyncStore.use();

export async function syncCoordinatorNotificationsFromServer() {
  if (syncing || getRole() !== "coordinator") return;
  if (!isOnline()) {
    notifSyncStore.set((s) => ({ ...s, syncing: false }));
    return;
  }
  syncing = true;
  notifSyncStore.set((s) => ({ ...s, syncing: true }));
  try {
    await syncNotifReads();
    // Back-fill: items already marked read on this device before durable read-state existed
    const legacyRead = (store.get() || []).filter((n) => n?.read && n.id && !isNotifRead(n.id)).map((n) => n.id);
    if (legacyRead.length) markNotifsRead(legacyRead);
    const me = Number(getUser()?.user_id);
    const [messages, parcelsRes, dupClaimsRes] = await Promise.all([
      listMessages().catch(() => []),
      api("/parcels").catch(() => null),
      api("/notifications/duplicate-claims").catch(() => null),
    ]);

    const incoming = [];

    // 0. Persistent High-Priority Duplicate Claim Warnings (never deleted when read or dismissed; pinned while UNRESOLVED)
    const dupAlerts = Array.isArray(dupClaimsRes?.alerts) ? dupClaimsRes.alerts : [];
    dupAlerts.forEach((a) => {
      if (!a?.alertId) return;
      const isUnresolved = String(a.status || "UNRESOLVED").toUpperCase() === "UNRESOLVED";
      const tsVal = new Date(a.lastAttemptAt || a.createdAt || Date.now()).getTime() || Date.now();
      incoming.push({
        id: `dup-claim:${a.alertId}`,
        alertId: a.alertId,
        type: "DUPLICATE_CLAIM_WARNING",
        severity: "HIGH",
        pinned: isUnresolved,
        alertStatus: a.status || "UNRESOLVED",
        resolutionLabel: a.resolutionLabel || null,
        attemptCount: Number(a.attemptCount || 1),
        transactionNumber: a.transactionNumber || "",
        kind: "seller",
        category: "verification",
        icon: "triangle-alert",
        tone: isUnresolved ? "red" : "amber",
        read: Boolean(a.read),
        title: a.title || "Possible duplicate claim detected",
        text: a.body || `Transaction number ${a.transactionNumber} was scanned by another seller. Review required.`,
        ts: tsVal,
        to: `/notifications/duplicate-claims/${a.alertId}`,
      });
    });

    if (Array.isArray(messages) && me) {
      messages
        .filter((m) => Number(m.receiver_id) === me && !m.is_read)
        .forEach((m) => {
          const senderRole = String(m.sender_role || "").toLowerCase() === "seller" ? "seller" : "rider";
          const tsVal = new Date(m.created_at || Date.now()).getTime() || Date.now();
          incoming.push({
            id: `msg:${m.message_id}`,
            kind: senderRole,
            category: "messages",
            icon: "message-circle",
            tone: "blue",
            read: false,
            title: `New message from ${m.sender_name || "User"}`,
            text: String(m.message || "").slice(0, 90),
            ts: tsVal,
            to: "/messages",
          });
        });
    }

    const parcels = Array.isArray(parcelsRes?.parcels) ? parcelsRes.parcels : [];
    parcels.forEach((p) => {
      if (!p?.parcel_id) return;
      const txn = p.transaction_number || p.parcel_id;
      const tsVal = new Date(p.updated_at || p.created_at || Date.now()).getTime() || Date.now();

      // 1. Seller uploaded packing video awaiting coordinator verification
      if (p.status === "VIDEO_SUBMITTED") {
        incoming.push({
          id: `verif-pending:${p.parcel_id}`,
          kind: "seller",
          category: "verification",
          icon: "video",
          tone: "orange",
          read: false,
          title: `Video ready for verification: ${txn}`,
          text: `${p.seller_name || "Seller"} submitted packing video for ${p.receiver_name || "Customer"}.`,
          ts: tsVal,
          to: "/verification",
        });
      }

      // 2. Rider Return to Hub awaiting coordinator confirmation
      const isRthPending =
        (p.return_to_hub || p.delivery_status === "RETURN_TO_HUB" || p.rth_status === "PENDING" || p.rth_status === "PENDING_CONFIRMATION") &&
        !p.rth_confirmed_at &&
        p.rth_status !== "CONFIRMED";
      if (isRthPending) {
        incoming.push({
          id: `rth-coord:${p.parcel_id}`,
          kind: "rider",
          category: "parcel",
          icon: "undo-2",
          tone: "red",
          read: false,
          title: `Return to Hub Pending: ${txn}`,
          text: `${p.rth_reason || p.last_failure || "Undelivered parcel"} · Awaiting hub confirmation.`,
          ts: new Date(p.rth_requested_at || p.return_to_hub_at || tsVal).getTime() || tsVal,
          to: "/verification",
        });
      } else if (p.rescheduled && p.delivery_status === "TO_DELIVER") {
        // 3. Rider rescheduled delivery attempt (Coordinator visibility)
        const dayNum = Math.max(1, Number(p.reschedule_count || 1));
        incoming.push({
          id: `resched-coord:${p.parcel_id}:${dayNum}:${p.scheduled_for || ""}`,
          kind: "rider",
          category: "parcel",
          icon: "calendar-days",
          tone: "orange",
          read: false,
          title: `Delivery Rescheduled (Day ${dayNum}/2): ${txn}`,
          text: `${p.receiver_name || "Customer"} · Next attempt: ${p.scheduled_for || "Next delivery day"} (${p.last_failure || "Buyer unavailable"}).`,
          ts: tsVal,
          to: "/parcels",
        });
      }
    });

    if (incoming.length === 0) return;

    // A notification that was ever marked as read (on this device or any other) must never come back unread
    // — even if it was pruned from the local list and re-generated from current parcel state.
    incoming.forEach((item) => {
      if (item.type !== "DUPLICATE_CLAIM_WARNING" && isNotifRead(item.id)) item.read = true;
    });

    store.set((prev) => {
      const byId = new Map(prev.map((item) => [item.id, item]));
      let changed = false;

      for (const item of incoming) {
        const existing = byId.get(item.id);
        if (!existing) {
          byId.set(item.id, item);
          changed = true;
        } else {
          // For duplicate-claim alerts, server status/attempts/pinned/read stay authoritative (never deleted)
          const isDup = item.type === "DUPLICATE_CLAIM_WARNING";
          const nextRead = isDup ? Boolean(item.read) : Boolean(existing.read || item.read || isNotifRead(item.id));
          if (
            existing.read !== nextRead ||
            existing.title !== item.title ||
            existing.text !== item.text ||
            existing.category !== item.category ||
            existing.pinned !== item.pinned ||
            existing.alertStatus !== item.alertStatus ||
            existing.attemptCount !== item.attemptCount ||
            existing.ts !== item.ts
          ) {
            byId.set(item.id, { ...existing, ...item, read: nextRead });
            changed = true;
          }
        }
      }

      if (!changed) return prev;
      return Array.from(byId.values())
        .sort((a, b) => {
          const pinA = a.pinned ? 1 : 0;
          const pinB = b.pinned ? 1 : 0;
          if (pinA !== pinB) return pinB - pinA;
          return (Number(b.ts) || 0) - (Number(a.ts) || 0);
        })
        .slice(0, 120);
    });
  } catch {
    /* keep bell usable on transient network errors */
  } finally {
    syncing = false;
    notifSyncStore.set((s) => ({
      syncing: false,
      syncedOnce: true,
      lastSyncedAt: isOnline() ? Date.now() : s.lastSyncedAt,
    }));
  }
}

export function classifyNotification(n, isAnnouncement = false) {
  if (isAnnouncement) return "announcements";
  if (n?.category === "announcements") return "announcements";
  if (n?.category === "messages") return "messages";
  if (n?.category === "verification") return "verification";
  if (n?.category === "parcel") return "parcel";

  const txt = `${n?.title || ""} ${n?.text || ""}`.toLowerCase();
  if (n?.kind === "announcement" || txt.includes("announcement")) return "announcements";
  if (
    n?.kind === "message" ||
    n?.to === "/messages" ||
    txt.includes("message") ||
    txt.includes("reply")
  ) {
    return "messages";
  }
  if (txt.includes("video") || txt.includes("verif") || txt.includes("reupload") || txt.includes("rejected")) {
    return "verification";
  }
  return "parcel";
}

export function timeAgo(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "Just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min${m > 1 ? "s" : ""} ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr${h > 1 ? "s" : ""} ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d > 1 ? "s" : ""} ago`;
}
