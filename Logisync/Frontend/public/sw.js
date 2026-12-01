/* LogiSync Desktop Browser Web Push Service Worker
 * Handles Hub Announcements.
 */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload;
  try {
    payload = event.data.json();
  } catch {
    return;
  }

  if (!payload) return;

  if (payload.type === "duplicate_claim_warning") {
    const title = payload.title || "Possible duplicate claim detected";
    const body = payload.body || "A duplicate transaction number scan requires Coordinator review.";
    const alertId = payload.alertId || null;
    const tag = alertId ? `logisync-duplicate-claim-${alertId}` : "logisync-duplicate-claim";
    const reviewUrl = payload.url || (alertId ? `/notifications/duplicate-claims/${alertId}` : "/notifications");

    event.waitUntil(
      self.registration.showNotification(title, {
        body,
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        tag,
        renotify: true,
        requireInteraction: true,
        actions: [{ action: "messages", title: "See Messages" }],
        data: {
          type: "duplicate_claim_warning",
          url: reviewUrl,
          messagesUrl: "/messages",
          alertId,
        },
      })
    );
    return;
  }

  if (payload.type !== "hub_announcement") {
    return;
  }

  const title = payload.title || "LogiSync Hub Announcement";
  const body = payload.body || "A new coordinator announcement has been posted.";
  const tag = payload.announcementId
    ? `logisync-announcement-${payload.announcementId}`
    : "logisync-announcement";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag,
      renotify: false,
      data: {
        type: "hub_announcement",
        url: payload.url || "/notifications",
        announcementId: payload.announcementId || null,
      },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetPath =
    event.action === "messages"
      ? data.messagesUrl || "/messages"
      : data.url || "/notifications";
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          client.focus();
          if ("navigate" in client) {
            return client.navigate(targetUrl).catch(() => client);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
