import { api, getToken, getUser } from "../api.js";
import { createStore } from "./createStore.js";
import { isOnline } from "../utils/network.js";

// Durable notification read-state.
// Read IDs are saved on this device AND on the server (per user), so a notification that was
// marked as read never comes back as "new" — even after the browser clears its storage
// (e.g. iOS Safari evicts site data after ~7 days) or when the user switches device/browser.

const readStore = createStore({}, "pt-notif-reads"); // { [userId]: { [notifId]: 1 } }
const pendingStore = createStore({}, "pt-notif-reads-pending"); // { [userId]: { [notifId]: 1 } } not yet saved on server
const toastedStore = createStore({}, "pt-notif-toasted"); // { [userId]: { [notifId]: ts } } already popped up

const MAX_LOCAL_READS = 3000;
const FRESH_POPUP_WINDOW_MS = 15 * 60 * 1000;

const uid = () => String(getUser()?.user_id ?? "");

function trimMap(map, max) {
  const keys = Object.keys(map);
  if (keys.length <= max) return map;
  const next = {};
  keys.slice(keys.length - max).forEach((k) => {
    next[k] = map[k];
  });
  return next;
}

export const useNotifReadMap = () => {
  const all = readStore.use();
  return all[uid()] || EMPTY;
};
const EMPTY = Object.freeze({});

export const isNotifRead = (id) => Boolean((readStore.get()[uid()] || {})[id]);

let flushing = false;
export async function flushPendingReads() {
  const me = uid();
  if (!me || flushing || !getToken() || !isOnline()) return;
  const pending = Object.keys(pendingStore.get()[me] || {});
  if (pending.length === 0) return;
  flushing = true;
  try {
    for (let i = 0; i < pending.length; i += 500) {
      const chunk = pending.slice(i, i + 500);
      await api("/notifications/reads", { method: "POST", body: { ids: chunk } });
      pendingStore.set((s) => {
        const mine = { ...(s[me] || {}) };
        chunk.forEach((id) => delete mine[id]);
        return { ...s, [me]: mine };
      });
    }
  } catch {
    /* keep pending; retried on next sync */
  } finally {
    flushing = false;
  }
}

export function markNotifsRead(ids) {
  const me = uid();
  const list = [...new Set((ids || []).map((v) => String(v ?? "").trim()).filter(Boolean))];
  if (!me || list.length === 0) return;
  const patch = Object.fromEntries(list.map((id) => [id, 1]));
  readStore.set((s) => ({ ...s, [me]: trimMap({ ...(s[me] || {}), ...patch }, MAX_LOCAL_READS) }));
  pendingStore.set((s) => ({ ...s, [me]: { ...(s[me] || {}), ...patch } }));
  flushPendingReads();
}

// One-time import of the old per-device read map so nothing re-appears as unread after upgrade.
function importLegacyReads() {
  const me = uid();
  if (!me) return;
  try {
    const flag = `pt-notif-reads-migrated:${me}`;
    if (localStorage.getItem(flag)) return;
    const raw = localStorage.getItem("pt-portal-read");
    const legacy = raw ? JSON.parse(raw)?.[me] : null;
    const ids = legacy && typeof legacy === "object" ? Object.keys(legacy) : [];
    if (ids.length) markNotifsRead(ids);
    localStorage.setItem(flag, "1");
  } catch {
    /* ignore */
  }
}

let pulling = null;
let lastPullAt = 0;
export async function syncNotifReads({ force = false } = {}) {
  const me = uid();
  if (!me || !getToken() || !isOnline()) return;
  if (pulling) return pulling;
  if (!force && Date.now() - lastPullAt < 10000) return;
  pulling = (async () => {
    try {
      importLegacyReads();
      await flushPendingReads();
      const data = await api("/notifications/reads");
      const ids = Array.isArray(data?.ids) ? data.ids : [];
      lastPullAt = Date.now();
      if (ids.length) {
        const current = readStore.get()[me] || {};
        const missing = ids.filter((id) => !current[id]);
        if (missing.length) {
          const patch = Object.fromEntries(missing.map((id) => [id, 1]));
          readStore.set((s) => ({ ...s, [me]: trimMap({ ...(s[me] || {}), ...patch }, MAX_LOCAL_READS) }));
        }
      }
    } catch {
      /* offline / transient — local read state still applies */
    } finally {
      pulling = null;
    }
  })();
  return pulling;
}

// Pop-up toast guard: only for genuinely NEW, unread items — never for old items that
// simply (re)appeared after a reload/resync, and never twice for the same notification.
export function shouldPopupNotification(n) {
  const me = uid();
  if (!me || !n?.id || n.read) return false;
  if (isNotifRead(n.id)) return false;
  const ts = Number(n.ts) || 0;
  if (!ts || Date.now() - ts > FRESH_POPUP_WINDOW_MS) return false;
  const toasted = toastedStore.get()[me] || {};
  if (toasted[n.id]) return false;
  toastedStore.set((s) => ({
    ...s,
    [me]: trimMap({ ...(s[me] || {}), [n.id]: Date.now() }, 300),
  }));
  return true;
}
