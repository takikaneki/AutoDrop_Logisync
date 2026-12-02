import { Link } from "react-router-dom";
import Icon from "./Icon.jsx";

const when = (ts) => new Date(ts).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

// Announcements ng Coordinator. Magkaiba ang kulay (orange) sa regular na notifications at laging nasa itaas ng table.
// items = [{ id, title, text, ts, read?, toRiders?, toSellers? }]
// onOpen(item) = markahan bilang nabasa  ·  onMarkAll(items) = markahan lahat bilang nabasa
// manageTo = link para pamahalaan ang announcements (Coordinator lang)
export default function AnnouncementsPanel({ items, onOpen, onMarkAll, manageTo, heading = "Announcements from the Coordinator", limit }) {
  if (!items.length) return null;
  const shown = limit ? items.slice(0, limit) : items;
  const trackRead = items.some((a) => a.read !== undefined);
  const unreadCount = items.filter((a) => a.read === false).length;

  return (
    <section className="mb-6 overflow-hidden rounded-2xl border border-[#ffd2b8] bg-[#fff4ec] dark:border-[#5a4030] dark:bg-[#3f3128]" aria-label={heading}>
      <div className="flex flex-wrap items-center gap-2.5 border-b border-[#ffd9c4] px-6 py-4 max-[600px]:px-4 dark:border-[#5a4030]">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-white"><Icon name="megaphone" /></span>
        <h2 className="text-[17px] font-bold text-[#c2410c] dark:text-[#ffb27a]">{heading}</h2>
        <span className="ml-auto flex items-center gap-2">
          {trackRead && onMarkAll && unreadCount > 0 && (
            <button
              type="button"
              onClick={() => onMarkAll(items)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#ffc9a8] bg-white/80 px-2.5 py-1 text-[12px] font-bold text-brand transition hover:bg-white dark:border-[#5a4030] dark:bg-night-head dark:text-[#ffb27a]"
            >
              <Icon name="check-check" className="text-[12px]" /> Mark all as read
            </button>
          )}
          <span className="rounded-full bg-brand px-2.5 py-0.5 text-[12px] font-bold text-white" title={trackRead ? `${unreadCount} unread` : undefined}>
            {trackRead ? (unreadCount > 0 ? unreadCount : <Icon name="check" className="text-[11px]" />) : items.length}
          </span>
        </span>
      </div>
      <ul>
        {shown.map((a, i) => {
          const isUnread = a.read === false;
          return (
            <li key={a.id} className={`border-b border-[#ffe3d2] last:border-0 dark:border-[#5a4030] ${trackRead && !isUnread ? "opacity-80" : ""}`}>
              <button onClick={() => onOpen?.(a)} className="flex w-full gap-4 px-6 py-4 text-left hover:bg-[#ffede0] max-[600px]:px-4 dark:hover:bg-[#4a382c]">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h3 className="text-[15px] font-bold">
                      {a.title}
                      {i === 0 && <span className="ml-2 rounded-full bg-brand px-2 py-0.5 align-middle text-[11px] font-bold uppercase text-white">Latest</span>}
                      {isUnread && <span className="ml-2 inline-block h-2.5 w-2.5 rounded-full bg-brand align-middle" aria-label="Unread" />}
                      {trackRead && !isUnread && <span className="ml-2 align-middle text-[11px] font-semibold text-[#b07a58]">Read</span>}
                    </h3>
                    <small className="text-[12px] text-[#b07a58]">{when(a.ts)}</small>
                  </div>
                  <p className="mt-1.5 text-[14px] leading-relaxed text-[#6b4a35] dark:text-[#e8d6c9]">{a.text}</p>
                  {(a.toRiders !== undefined || a.toSellers !== undefined) && (
                    <div className="mt-2.5 flex gap-2">
                      {a.toRiders && <span className="rounded-full bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-[#4285c5] dark:bg-night-head">Riders</span>}
                      {a.toSellers && <span className="rounded-full bg-white/70 px-2.5 py-1 text-[11px] font-semibold text-brand dark:bg-night-head">Sellers</span>}
                    </div>
                  )}
                </div>
              </button>
              {isUnread && onOpen && (
                <div className="-mt-2 px-6 pb-3 max-[600px]:px-4">
                  <button
                    type="button"
                    onClick={() => onOpen(a)}
                    className="inline-flex items-center gap-1.5 text-[12px] font-bold text-brand hover:underline"
                  >
                    <Icon name="check" className="text-[12px]" /> Mark as read
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {manageTo && (
        <div className="border-t border-[#ffe3d2] px-6 py-3 text-right dark:border-[#5a4030]">
          <Link to={manageTo} className="text-[13px] font-bold text-brand hover:underline">Manage announcements →</Link>
        </div>
      )}
    </section>
  );
}
