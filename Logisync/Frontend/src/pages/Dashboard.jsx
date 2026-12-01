import { Link } from "react-router-dom";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import Topbar from "../components/Topbar.jsx";
import { EmptyState, StatusBadge, TableSkeleton } from "../components/ui.jsx";
import BentoKpiRow from "../components/dashboard/BentoKpiRow.jsx";
import PortalHeroBanner from "../components/dashboard/PortalHeroBanner.jsx";
import DashboardRightRail from "../components/dashboard/DashboardRightRail.jsx";
import RecentActivity from "../components/audit/RecentActivity.jsx";
import CoordinatorRthSection from "../components/coordinator/CoordinatorRthSection.jsx";
import {
  CachedDataNotice,
  ChartCardSkeleton,
  LoadErrorState,
  OfflineState,
  ParcelCardListSkeleton,
  SkeletonBlock,
} from "../components/Skeletons.jsx";
import { FilterSelect } from "../components/SearchFilterBar.jsx";
import { listParcels } from "../services/parcelService.js";
import { useNetworkResource } from "../hooks/useNetworkResource.js";
import { parcelStats } from "../utils/stats.js";
import { buildParcelSeries, statusTotals } from "../utils/analytics.js";
import { getParcelStatus } from "../utils/parcelStatus.js";
import { formatDate } from "../utils/format.js";
import Icon from "../components/Icon.jsx";

const panel = "bg-white border border-[#e5e8ee] rounded-2xl p-[30px] min-w-0 dark:bg-night-panel dark:border-night-line max-[600px]:p-4";
const COLORS = { Delivered: "#16a34a", "In Transit": "#fb923c", Failed: "#d94747" };
const PERIODS = [["day", "By Day"], ["week", "By Week"], ["month", "By Month"]];
const TITLES = { day: "Parcels per day (Mon–Sun)", week: "Parcels per week", month: "Parcels per month" };
const tick = { fontSize: 13, fill: "#8a8a8a" };

export default function Dashboard() {
  const {
    data: real,
    loading: loadingStats,
    error: parcelsError,
    offlineEmpty,
    isStaleOffline,
    cachedAt,
    reload: reloadParcels,
  } = useNetworkResource(
    "coordinator-dashboard-parcels",
    async () => {
      const list = await listParcels();
      return (Array.isArray(list) ? list : []).filter((p) => p && p.parcel_id !== "PX123456");
    },
    { initialData: [] }
  );
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 820px)").matches : false
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 820px)");
    const onChange = (e) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    if (mq.addEventListener) {
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  const stats = parcelStats(real);
  const v = (n) => (loadingStats ? "…" : n);
  const countStatus = (s) => real.filter((p) => p.status === s).length;
  const needsVerificationCount = useMemo(() => countStatus("VIDEO_SUBMITTED"), [real]);
  const verifiedReadyCount = useMemo(() => countStatus("VERIFIED"), [real]);
  const deliveredCount = useMemo(
    () => real.filter((p) => getParcelStatus(p) === "Delivered").length,
    [real]
  );
  const inTransitCount = useMemo(
    () =>
      real.filter((p) => {
        const s = getParcelStatus(p);
        return s === "In Transit" || s === "Rescheduled";
      }).length,
    [real]
  );
  const failedOrRthCount = useMemo(
    () =>
      real.filter((p) => {
        const s = getParcelStatus(p);
        return (
          s === "Failed Delivery" ||
          s === "Rejected" ||
          String(p.status || "").toUpperCase() === "REJECTED" ||
          s === "Return to Hub" ||
          String(s || "").startsWith("Return to Hub") ||
          Boolean(p.returnToHub || p.return_to_hub)
        );
      }).length,
    [real]
  );

  const [period, setPeriod] = useState("day");
  const [weekOffset, setWeekOffset] = useState(0);
  const changePeriod = (p) => { setPeriod(p); setWeekOffset(0); };

  const series = useMemo(() => buildParcelSeries(real, period, weekOffset), [real, period, weekOffset]);
  const pie = useMemo(() => statusTotals(real), [real]);

  const recentRows = useMemo(() => {
    return real.slice(0, 6).map((p) => ({
      id: p.transaction_number || p.parcel_id,
      parcelId: p.parcel_id,
      seller: p.seller_name || p.seller || "Seller",
      status: p.returnToHub ? "Return to Hub" : p.rescheduled ? "Rescheduled" : getParcelStatus(p),
      verification:
        p.verification_status ||
        (p.status === "REJECTED" ? "Flagged" : ["VERIFIED", "OUT_FOR_DELIVERY", "RESCHEDULED", "DELIVERED", "RETURN_TO_HUB"].includes(p.status) ? "Verified" : "Pending"),
      date: formatDate(p.created_at),
    }));
  }, [real]);

  const verifiedTotal = useMemo(
    () => real.filter((p) => ["VERIFIED", "OUT_FOR_DELIVERY", "RESCHEDULED", "DELIVERED"].includes(p.status)).length,
    [real]
  );

  const verificationRate = real.length ? `${Math.round((verifiedTotal / real.length) * 100)}%` : "0%";

  const actionQueue = useMemo(() => {
    return real
      .filter((p) => p.status === "VIDEO_SUBMITTED")
      .slice(0, 5)
      .map((p) => ({
        id: p.parcel_id,
        title: p.transaction_number || p.parcel_id,
        subtitle: `${p.seller_name || p.seller || "Seller"} · Needs verification`,
        meta: formatDate(p.created_at),
        icon: "video",
        tone: "warn",
        to: `/verification?txn=${encodeURIComponent(p.transaction_number || p.parcel_id)}`,
      }));
  }, [real]);

  const miniBars = useMemo(() => {
    const pts = Array.isArray(series) ? series.slice(-6) : [];
    if (pts.length > 0 && pts.some((d) => (d.Delivered || 0) + (d["In Transit"] || 0) + (d.Failed || 0) > 0)) {
      return pts.map((d) => ({
        label: String(d.label || d.name || "").slice(0, 3),
        value: (d.Delivered || 0) + (d["In Transit"] || 0) + (d.Failed || 0),
      }));
    }
    return [
      { label: "Wait", value: countStatus("WAITING_FOR_VIDEO") },
      { label: "Video", value: countStatus("VIDEO_SUBMITTED") },
      { label: "Verif", value: countStatus("VERIFIED") },
      { label: "Out", value: countStatus("OUT_FOR_DELIVERY") },
      { label: "Done", value: countStatus("DELIVERED") },
    ];
  }, [series, real]);

  return (
    <>
      <Topbar title="Dashboard" />

      {isStaleOffline && <CachedDataNotice updatedAt={cachedAt} />}
      {parcelsError && !real.length && (
        <div className="mb-6">
          <LoadErrorState title="Unable to load dashboard data" message={parcelsError} onRetry={reloadParcels} compact />
        </div>
      )}

      {/* 1. BENTO OVERVIEW GRID (No Maps) — Mobile: Banner -> Cards; Desktop: Cards -> Banner + Right Rail */}
      <section className="mb-7 max-[600px]:mb-4 grid grid-cols-[1.85fr_1fr] items-stretch gap-5 max-[1150px]:grid-cols-1">
        <div className="flex flex-col gap-4">
          <div className="order-2 min-[821px]:order-1">
            {offlineEmpty ? (
              <OfflineState
                compact
                title="Dashboard metrics unavailable offline"
                text="Connect to the internet to fetch the latest hub counts."
                onRetry={reloadParcels}
              />
            ) : (
              <BentoKpiRow
                loading={loadingStats}
                cards={[
                  {
                    label: "Total Parcels",
                    value: v(stats.total),
                    tone: "dark",
                    to: "/parcels",
                    badge: "All Shipments",
                    icon: "package",
                    subtext: `${v(failedOrRthCount)} failed / return to hub`,
                  },
                  {
                    label: "Needs Verification",
                    value: v(needsVerificationCount),
                    tone: "yellow",
                    to: "/verification?status=VIDEO_SUBMITTED",
                    badge: "Pending Review",
                    icon: "clock",
                    subtext: "Awaiting hub approval",
                  },
                  {
                    label: "Verified Parcels",
                    value: v(verifiedReadyCount),
                    tone: "green",
                    to: "/verification?status=VERIFIED",
                    badge: "Cleared",
                    icon: "circle-check",
                    subtext: "Ready for rider dispatch",
                  },
                ]}
              />
            )}
          </div>

          <div className="order-1 min-[821px]:order-2">
            <PortalHeroBanner
              role="coordinator"
              loading={loadingStats}
              pipeline={[
                { label: "Needs Review", count: offlineEmpty ? "—" : v(needsVerificationCount), icon: "video", tone: "yellow", to: "/verification?status=VIDEO_SUBMITTED" },
                { label: "In Transit", count: offlineEmpty ? "—" : v(inTransitCount), icon: "truck", tone: "orange", to: "/parcels?status=In%20Transit" },
                { label: "Delivered", count: offlineEmpty ? "—" : v(deliveredCount), icon: "circle-check", tone: "green", to: "/parcels?status=Delivered" },
                { label: "Failed / Return to Hub", count: offlineEmpty ? "—" : v(failedOrRthCount), icon: "triangle-alert", tone: "red", to: "/parcels?status=Failed%20%2F%20Return%20to%20Hub" },
              ]}
            />
          </div>
        </div>

        <div className="hidden min-[821px]:grid">
          <DashboardRightRail
            variant="slate"
            loading={loadingStats}
            tasksTitle="Action Queue"
            seeAllTo="/verification"
            tasks={actionQueue}
            emptyText={
              offlineEmpty
                ? "Action queue is unavailable while offline."
                : "No pending verification proofs right now."
            }
            summary={{
              label: "Verification Rate",
              value: offlineEmpty ? "—" : loadingStats ? "…" : verificationRate,
              sublabel: offlineEmpty ? "Offline" : `${v(verifiedTotal)} of ${v(real.length)} cleared`,
              bars: miniBars,
            }}
          />
        </div>
      </section>

      {/* RETURN TO HUB (RTH) DEDICATED SECTION */}
      <CoordinatorRthSection />

      {/* 2. ANALYTICS */}
      <h2 className="mb-4 max-[600px]:mb-3 text-[19px] max-[600px]:text-[17px] font-bold"><Icon name="trending-up" className="mr-2 text-orange-500" />Analytics</h2>

      <section className="mb-6 max-[600px]:mb-4 grid grid-cols-[1.9fr_1fr] items-stretch gap-5 max-[600px]:gap-4 max-[1023px]:grid-cols-1">
        <div className={panel}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-[17px] max-[600px]:text-[15.5px] font-bold">{TITLES[period]}</h3>
            <div className="flex items-center gap-2">
              <FilterSelect
                value={period}
                onChange={(e) => changePeriod(e.target.value)}
                icon="calendar-days"
                align="right"
                className="w-[145px]"
                ariaLabel="Time period"
              >
                {PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </FilterSelect>
            </div>
          </div>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px] text-[#8a8a8a]">
            {period === "day" && (
              <button type="button" onClick={() => setWeekOffset((n) => n - 1)} aria-label="Previous week" className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#e5e5e5] hover:border-orange-500 hover:text-orange-500 dark:border-night-line"><Icon name="chevron-left" className="text-[11px]" /></button>
            )}
            {loadingStats ? (
              <SkeletonBlock className="h-4 w-36" />
            ) : (
              <span>{series.range} · {offlineEmpty ? "—" : series.total} parcels</span>
            )}
            {period === "day" && (
              <>
                <button type="button" onClick={() => setWeekOffset((n) => Math.min(0, n + 1))} disabled={weekOffset === 0} aria-label="Next week" className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#e5e5e5] hover:border-orange-500 hover:text-orange-500 disabled:opacity-40 disabled:hover:border-[#e5e5e5] disabled:hover:text-inherit dark:border-night-line"><Icon name="chevron-right" className="text-[11px]" /></button>
                {weekOffset !== 0 && <button type="button" onClick={() => setWeekOffset(0)} className="text-orange-500 hover:underline">This week</button>}
              </>
            )}
          </div>
          {loadingStats ? (
            <ChartCardSkeleton variant="bar" heightClass="h-[380px] max-[820px]:h-[260px]" />
          ) : offlineEmpty ? (
            <OfflineState compact title="Analytics unavailable offline" text="Charts will refresh automatically once you reconnect." onRetry={reloadParcels} />
          ) : (
          <div className="h-[380px] max-[820px]:h-[260px] w-full min-w-0 overflow-hidden">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={series.rows}
                margin={
                  isMobile
                    ? { top: 10, right: 6, left: -24, bottom: 4 }
                    : { top: 5, right: 10, left: -12, bottom: 0 }
                }
              >
                <CartesianGrid strokeDasharray="4 4" stroke="#e4e8ef" vertical={false} />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  tick={isMobile ? { fontSize: 11, fill: "#8a8a8a" } : tick}
                  tickMargin={isMobile ? 6 : 4}
                  interval={0}
                />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  tick={isMobile ? { fontSize: 11, fill: "#8a8a8a" } : tick}
                  width={isMobile ? 42 : 56}
                  allowDecimals={false}
                />
                <Tooltip cursor={{ fill: "rgba(249,115,22,.08)" }} labelFormatter={(_, items) => items?.[0]?.payload?.full} />
                <Legend
                  iconType="circle"
                  iconSize={isMobile ? 9 : 12}
                  verticalAlign="bottom"
                  height={34}
                  wrapperStyle={
                    isMobile
                      ? { fontSize: 12, paddingTop: 10, lineHeight: "18px" }
                      : { fontSize: 13, paddingTop: 8 }
                  }
                />
                <Bar dataKey="Delivered" stackId="a" fill={COLORS.Delivered} maxBarSize={isMobile ? 28 : 48} />
                <Bar dataKey="In Transit" stackId="a" fill={COLORS["In Transit"]} maxBarSize={isMobile ? 28 : 48} />
                <Bar dataKey="Failed" stackId="a" fill={COLORS.Failed} radius={[5, 5, 0, 0]} maxBarSize={isMobile ? 28 : 48} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          )}
        </div>

        <div className={panel}>
          <div className="mb-4 max-[600px]:mb-2 flex flex-wrap items-start justify-between gap-3">
            <h3 className="text-[17px] max-[600px]:text-[15.5px] font-bold">Status breakdown</h3>
            {!loadingStats && !offlineEmpty && (
              <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-[12px]">
                {(() => {
                  const totalPie = pie.reduce((sum, item) => sum + (Number(item.value) || 0), 0);
                  return pie.map((item) => {
                    const val = Number(item.value) || 0;
                    const pct = totalPie ? Math.round((val / totalPie) * 100) : 0;
                    return (
                      <span
                        key={item.name}
                        className="inline-flex items-center gap-1.5 font-semibold tabular-nums text-[#475569] dark:text-[#d1c9c2]"
                      >
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: COLORS[item.name] }}
                        />
                        <span className="font-bold text-[#0f172a] dark:text-white">{val}</span>
                        <span className="text-[#94a3b8]">({pct}%)</span>
                      </span>
                    );
                  });
                })()}
              </div>
            )}
          </div>
          {loadingStats ? (
            <ChartCardSkeleton variant="donut" heightClass="h-[380px] max-[820px]:h-[275px]" />
          ) : offlineEmpty ? (
            <OfflineState compact title="Status breakdown unavailable" text="Reconnect to view live status percentages." onRetry={reloadParcels} />
          ) : (
          <div className="h-[380px] max-[820px]:h-[275px] w-full min-w-0 overflow-hidden">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart margin={{ top: 6, right: 6, left: 6, bottom: 6 }}>
                <Pie
                  data={pie}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="45%"
                  innerRadius={isMobile ? 50 : 70}
                  outerRadius={isMobile ? 80 : 112}
                  paddingAngle={2}
                  stroke="none"
                >
                  {pie.map((s) => <Cell key={s.name} fill={COLORS[s.name]} />)}
                </Pie>
                <Tooltip />
                <Legend
                  iconType="circle"
                  iconSize={isMobile ? 9 : 12}
                  verticalAlign="bottom"
                  align="center"
                  height={36}
                  wrapperStyle={
                    isMobile
                      ? { fontSize: 12, paddingTop: 12, lineHeight: "18px" }
                      : { fontSize: 13, paddingTop: 10 }
                  }
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          )}
        </div>
      </section>

      {/* 3. RECENT PARCELS (Desktop only; mobile Home shows Banner -> Cards -> Graph) */}
      <section className="hidden min-[821px]:block mb-6 max-[600px]:mb-4">
        <div className={`${panel} overflow-hidden`}>
          <div className="mb-5 max-[600px]:mb-3.5 flex items-center justify-between gap-3">
            <h2 className="text-[19px] max-[600px]:text-[17px] font-bold"><Icon name="package" className="mr-2 text-orange-500" />Recent Parcels</h2>
            <Link to="/parcels" className="whitespace-nowrap text-sm font-bold text-orange-500 hover:underline">View All →</Link>
          </div>
          {offlineEmpty ? (
            <OfflineState compact title="Recent parcels unavailable offline" text="Reconnect to load recent hub parcels." onRetry={reloadParcels} />
          ) : (
          <>
          <div className="hidden min-[701px]:block max-h-[360px] overflow-auto rounded-[10px] border border-[#e5e8ee] dark:border-night-line">
            <table className="w-full min-w-[580px] border-collapse">
              <thead className="sticky top-0 z-10 bg-[#0f172a] dark:bg-[#d9482b]">
                <tr className="text-left text-xs uppercase tracking-wider text-white/90">
                  {["Tracking ID", "Seller", "Status", "Verification", "Date"].map((h) => (
                    <th key={h} className="px-4 py-3.5 font-normal">{h}</th>
                  ))}
                </tr>
              </thead>
              {loadingStats ? (
                <TableSkeleton rows={5} cols={5} />
              ) : (
              <tbody>
                {recentRows.map((p) => {
                  const cell = "px-4 py-3.5 border-b border-[#edf0f4] dark:border-night-line";
                  return (
                    <tr key={p.id} className="text-sm text-[#52627a] hover:bg-[#fffaf7] dark:text-[#d1c9c2] dark:hover:bg-night-head">
                      <td className={`${cell} whitespace-nowrap font-semibold text-[#27364f] dark:text-[#f1eeeb]`}>
                        {p.parcelId ? <Link to={`/parcels/${encodeURIComponent(p.parcelId)}`} className="text-brand hover:underline">{p.id}</Link> : p.id}
                      </td>
                      <td className={`${cell} whitespace-nowrap`}>{p.seller}</td>
                      <td className={cell}><StatusBadge status={p.status} /></td>
                      <td className={cell}><StatusBadge status={p.verification} /></td>
                      <td className={`${cell} whitespace-nowrap`}>{p.date}</td>
                    </tr>
                  );
                })}
              </tbody>
              )}
            </table>
            {!loadingStats && recentRows.length === 0 && (
              <EmptyState icon="package-open" title="No parcels yet" text="Registered parcels will appear here." />
            )}
          </div>
          <div className="min-[701px]:hidden space-y-2.5">
            {loadingStats ? (
              <ParcelCardListSkeleton count={3} label="Loading recent parcels" />
            ) : recentRows.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-[#edf0f4] bg-[#fcfcfd] p-3.5 dark:border-night-line dark:bg-night-head"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {p.parcelId ? (
                      <Link to={`/parcels/${encodeURIComponent(p.parcelId)}`} className="block truncate text-[14px] font-bold text-brand hover:underline">
                        {p.id}
                      </Link>
                    ) : (
                      <strong className="block truncate text-[14px] text-[#27364f] dark:text-[#f1eeeb]">{p.id}</strong>
                    )}
                    <span className="text-[12px] text-[#888]">{p.seller} · {p.date}</span>
                  </div>
                  <StatusBadge status={p.status} />
                </div>
                <div className="mt-2 flex items-center justify-between border-t border-[#f1f3f7] pt-2 text-[12px] text-[#777] dark:border-night-line">
                  <span>Verification</span>
                  <StatusBadge status={p.verification} />
                </div>
              </div>
            ))}
          </div>
          </>
          )}
        </div>
      </section>

      {/* 4. RECENT ACTIVITY (Desktop only; mobile Activity Log is under Settings) */}
      <div className="hidden min-[821px]:block mt-6 max-[600px]:mt-4"><RecentActivity to="/audit" /></div>
    </>
  );
}
