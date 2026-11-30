import { useEffect, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import Topbar from "../components/Topbar.jsx";
import { listParcels } from "../services/parcelService.js";
import { useNetworkResource } from "../hooks/useNetworkResource.js";
import {
  CachedDataNotice,
  ChartCardSkeleton,
  LoadErrorState,
  OfflineState,
  SkeletonBlock,
} from "../components/Skeletons.jsx";
import Icon from "../components/Icon.jsx";

const VERIFIED_STATUSES = new Set([
  "VERIFIED",
  "OUT_FOR_DELIVERY",
  "RESCHEDULED",
  "DELIVERED",
  "RETURN_TO_HUB",
  "RTH_PENDING",
  "RTH_CONFIRMED",
  "DELIVERY_FAILED",
]);

const DISPATCHED_STATUSES = new Set([
  "OUT_FOR_DELIVERY",
  "RESCHEDULED",
  "DELIVERED",
  "RETURN_TO_HUB",
  "RTH_PENDING",
  "RTH_CONFIRMED",
  "DELIVERY_FAILED",
]);

function RateDonutCard({
  title,
  subtitle,
  pct,
  centerLabel,
  strokeClass,
  dotClass,
  badgeClass,
  icon,
  primaryLabel,
  primaryCount,
  secondaryLabel,
  secondaryCount,
  secondaryPct,
  liveLabel,
  loading,
}) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  return (
    <section
      aria-label={title}
      className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_12px_rgba(15,23,42,0.04)] dark:border-night-line dark:bg-night-panel"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${badgeClass}`}>
            <Icon name={icon} className="text-[16px]" />
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[15.5px] font-extrabold text-[#0f172a] dark:text-white">
              {title}
            </h2>
            <p className="truncate text-[11.5px] font-medium text-slate-500 dark:text-[#9c948c]">
              {subtitle}
            </p>
          </div>
        </div>
        <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-300">
          {liveLabel}
        </span>
      </div>

      {loading ? (
        <ChartCardSkeleton variant="donut" heightClass="h-[190px]" />
      ) : (
        <div className="mt-5 flex flex-wrap items-center justify-around gap-4">
          {/* Circular Donut Progress */}
          <div className="relative flex h-[136px] w-[136px] shrink-0 items-center justify-center">
            <svg viewBox="0 0 136 136" className="h-full w-full -rotate-90" aria-hidden="true">
              <circle
                cx="68"
                cy="68"
                r={radius}
                fill="none"
                strokeWidth="14"
                className="stroke-slate-200 dark:stroke-night-head"
              />
              <circle
                cx="68"
                cy="68"
                r={radius}
                fill="none"
                strokeWidth="14"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                className={`${strokeClass} transition-[stroke-dashoffset] duration-700 ease-out`}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <strong className="text-[28px] font-extrabold leading-none tracking-tight text-[#0f172a] dark:text-white">
                {`${clamped}%`}
              </strong>
              <span className="mt-1 text-[11px] font-semibold text-slate-400">
                {centerLabel}
              </span>
            </div>
          </div>

          {/* Legend */}
          <div className="min-w-[124px] space-y-3">
            <div className="flex items-start gap-2.5">
              <span className={`mt-1.5 h-3 w-3 shrink-0 rounded-full ${dotClass}`} />
              <div>
                <span className="block text-[12px] font-semibold text-slate-500 dark:text-[#b8b0a8]">
                  {primaryLabel}
                </span>
                <strong className="block text-[15px] font-extrabold text-[#0f172a] dark:text-white">
                  {Number(primaryCount || 0).toLocaleString()}{" "}
                  <span className="text-[12px] font-bold text-slate-400">({clamped}%)</span>
                </strong>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full bg-slate-300 dark:bg-night-line" />
              <div>
                <span className="block text-[12px] font-semibold text-slate-500 dark:text-[#b8b0a8]">
                  {secondaryLabel}
                </span>
                <strong className="block text-[15px] font-extrabold text-[#0f172a] dark:text-white">
                  {Number(secondaryCount || 0).toLocaleString()}{" "}
                  <span className="text-[12px] font-bold text-slate-400">({secondaryPct}%)</span>
                </strong>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function BreakdownCard({ title, rows, loading }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_12px_rgba(15,23,42,0.04)] dark:border-night-line dark:bg-night-panel">
      <div className="border-b border-slate-100 px-4 py-3.5 dark:border-night-line">
        <h3 className="text-[15px] font-extrabold text-[#0f172a] dark:text-white">{title}</h3>
      </div>

      <div className="divide-y divide-slate-100 px-4 dark:divide-night-line">
        {rows.map((row) => (
          <Link
            key={row.label}
            to={row.to}
            className="flex items-center gap-3.5 py-3.5 transition hover:opacity-80"
          >
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${row.iconCls}`}>
              <Icon name={row.icon} className="text-[15px]" />
            </span>
            <div className="min-w-0 flex-1">
              <span className="block text-[12.5px] font-semibold text-slate-500 dark:text-[#b8b0a8]">
                {row.label}
              </span>
              {loading ? (
                <SkeletonBlock className="mt-1 h-5 w-16" />
              ) : (
                <strong className="block text-[18px] font-extrabold text-[#0f172a] dark:text-white">
                  {Number(row.value || 0).toLocaleString()}
                </strong>
              )}
            </div>
            <Icon name="chevron-right" className="shrink-0 text-[11px] text-slate-400" />
          </Link>
        ))}
      </div>
    </section>
  );
}

export default function CoordinatorAnalytics() {
  const navigate = useNavigate();
  const {
    data: parcels,
    loading,
    error,
    offlineEmpty,
    isStaleOffline,
    cachedAt,
    reload,
  } = useNetworkResource(
    "coordinator-analytics-parcels",
    async () => {
      const list = await listParcels();
      return (Array.isArray(list) ? list : []).filter((p) => p && p.parcel_id !== "PX123456");
    },
    { initialData: [] }
  );

  useEffect(() => {
    document.title = "Analytics · LogiSync";
  }, []);

  const stats = useMemo(() => {
    const total = parcels.length;
    const isVerified = (p) =>
      VERIFIED_STATUSES.has(p.status) ||
      (p.verification_status === "VERIFIED" && p.status !== "REJECTED");
    const isDispatched = (p) =>
      DISPATCHED_STATUSES.has(p.status) ||
      Boolean(p.rider_id) ||
      Boolean(p.returnToHub || p.rth_status);
    const isDelivered = (p) =>
      p.status === "DELIVERED" || p.delivery_status === "DELIVERED" || Boolean(p.delivered_at);
    const isRthOrFailed = (p) =>
      ["RETURN_TO_HUB", "RTH_PENDING", "RTH_CONFIRMED", "DELIVERY_FAILED"].includes(p.status) ||
      Boolean(p.returnToHub || p.rth_status);

    const verified = parcels.filter(isVerified).length;
    const notVerified = Math.max(0, total - verified);
    const needsVideo = parcels.filter((p) =>
      ["WAITING_FOR_VIDEO", "REUPLOAD_REQUESTED"].includes(p.status)
    ).length;
    const underReview = parcels.filter((p) => p.status === "VIDEO_SUBMITTED").length;
    const rejected = parcels.filter((p) => p.status === "REJECTED").length;

    const dispatched = parcels.filter((p) => isVerified(p) && isDispatched(p)).length;
    const readyAtHub = Math.max(0, verified - dispatched);
    const outForDelivery = parcels.filter((p) => p.status === "OUT_FOR_DELIVERY").length;
    const rescheduled = parcels.filter(
      (p) => (p.status === "RESCHEDULED" || p.rescheduled) && !isDelivered(p) && !isRthOrFailed(p)
    ).length;

    const delivered = parcels.filter(isDelivered).length;
    const returnFailed = parcels.filter(isRthOrFailed).length;
    const activeTransit = Math.max(0, dispatched - delivered - returnFailed);
    const notDeliveredDispatched = Math.max(0, dispatched - delivered);

    // 1. Verification Rate = Verified / Total Parcels
    const verifiedPct = total ? Math.round((verified / total) * 100) : 0;
    const notVerifiedPct = total ? 100 - verifiedPct : 0;

    // 2. Parcels Rate (Hub Dispatch Rate) = Dispatched / Verified Parcels
    const parcelsDispatchedPct = verified ? Math.round((dispatched / verified) * 100) : 0;
    const readyAtHubPct = verified ? 100 - parcelsDispatchedPct : 0;

    // 3. Delivery Rate = Delivered / Dispatched Parcels
    const deliveryPct = dispatched ? Math.round((delivered / dispatched) * 100) : 0;
    const remainingDeliveryPct = dispatched ? 100 - deliveryPct : 0;

    return {
      total,
      verified,
      notVerified,
      needsVideo,
      underReview,
      rejected,
      dispatched,
      readyAtHub,
      outForDelivery,
      rescheduled,
      delivered,
      activeTransit,
      returnFailed,
      notDeliveredDispatched,
      verifiedPct,
      notVerifiedPct,
      parcelsDispatchedPct,
      readyAtHubPct,
      deliveryPct,
      remainingDeliveryPct,
    };
  }, [parcels]);

  const handleBack = () => {
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate("/profile");
    }
  };

  const liveLabel = isStaleOffline ? "Cached" : "Live";

  return (
    <div className="min-h-[calc(100dvh-124px)] w-full bg-[#f7f8fb] pb-8 dark:bg-night-bg min-[821px]:bg-transparent min-[821px]:dark:bg-transparent">
      {/* Desktop Topbar */}
      <div className="hidden min-[821px]:block">
        <Topbar
          title="Analytics"
          subtitle="Hub overview of Verification Rate, Parcels Rate, and Delivery Rate."
        />
      </div>

      {/* Mobile Sticky Header: Back Arrow Left + Centered Title */}
      <div className="sticky top-14 z-30 flex h-[52px] items-center justify-between border-b border-slate-200/80 bg-white/95 px-3 backdrop-blur-md dark:border-night-line dark:bg-night-panel/95 min-[821px]:hidden">
        <button
          type="button"
          onClick={handleBack}
          aria-label="Go back"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#0f172a] transition active:scale-95 hover:bg-slate-100 dark:text-white dark:hover:bg-night-head"
        >
          <Icon name="arrow-left" className="text-[17px]" />
        </button>
        <h1 className="min-w-0 flex-1 truncate text-center text-[16.5px] font-extrabold tracking-tight text-[#0f172a] dark:text-white">
          Analytics
        </h1>
        <span className="h-10 w-10 shrink-0" aria-hidden="true" />
      </div>

      <div className="mx-auto max-w-6xl space-y-5 px-4 pt-4 min-[821px]:px-0 min-[821px]:pt-0">
        {isStaleOffline && <CachedDataNotice updatedAt={cachedAt} className="mb-0" />}
        {offlineEmpty ? (
          <OfflineState
            title="Analytics unavailable offline"
            text="Reconnect to the internet to load live hub analytics."
            onRetry={reload}
          />
        ) : error && !parcels.length ? (
          <LoadErrorState title="Unable to load analytics" message={error} onRetry={reload} />
        ) : (
          <>
            {/* 3 Primary Rate Donut Cards */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <RateDonutCard
                title="Verification Rate"
                subtitle="Verified vs. total parcels"
                pct={stats.verifiedPct}
                centerLabel="Verified"
                strokeClass="stroke-brand"
                dotClass="bg-brand"
                badgeClass="bg-brand-soft text-brand dark:bg-brand/20"
                icon="shield-check"
                primaryLabel="Verified"
                primaryCount={stats.verified}
                secondaryLabel="Not Verified"
                secondaryCount={stats.notVerified}
                secondaryPct={stats.notVerifiedPct}
                liveLabel={liveLabel}
                loading={loading}
              />

              <RateDonutCard
                title="Parcels Rate"
                subtitle="Dispatched vs. verified hub parcels"
                pct={stats.parcelsDispatchedPct}
                centerLabel="Dispatched"
                strokeClass="stroke-blue-600 dark:stroke-blue-500"
                dotClass="bg-blue-600 dark:bg-blue-500"
                badgeClass="bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400"
                icon="package"
                primaryLabel="Dispatched"
                primaryCount={stats.dispatched}
                secondaryLabel="Ready at Hub"
                secondaryCount={stats.readyAtHub}
                secondaryPct={stats.readyAtHubPct}
                liveLabel={liveLabel}
                loading={loading}
              />

              <RateDonutCard
                title="Delivery Rate"
                subtitle="Delivered vs. dispatched parcels"
                pct={stats.deliveryPct}
                centerLabel="Delivered"
                strokeClass="stroke-emerald-500"
                dotClass="bg-emerald-500"
                badgeClass="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400"
                icon="truck"
                primaryLabel="Delivered"
                primaryCount={stats.delivered}
                secondaryLabel="In Transit / RTH"
                secondaryCount={stats.notDeliveredDispatched}
                secondaryPct={stats.remainingDeliveryPct}
                liveLabel={liveLabel}
                loading={loading}
              />
            </div>

            {/* Detailed Hub Statistics Breakdown */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <BreakdownCard
                title="Verification Statistics"
                loading={loading}
                rows={[
                  {
                    label: "Total Parcels",
                    value: stats.total,
                    icon: "package",
                    iconCls: "bg-brand-soft text-brand dark:bg-night-head",
                    to: "/parcels",
                  },
                  {
                    label: "Verified Parcels",
                    value: stats.verified,
                    icon: "circle-check",
                    iconCls: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400",
                    to: "/verification?status=VERIFIED",
                  },
                  {
                    label: "Under Verification",
                    value: stats.underReview,
                    icon: "clock",
                    iconCls: "bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400",
                    to: "/verification?status=VIDEO_SUBMITTED",
                  },
                  {
                    label: "Needs Video / Re-upload",
                    value: stats.needsVideo,
                    icon: "video",
                    iconCls: "bg-orange-50 text-brand dark:bg-brand/15 dark:text-[#fb923c]",
                    to: "/parcels",
                  },
                  {
                    label: "Rejected",
                    value: stats.rejected,
                    icon: "circle-x",
                    iconCls: "bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400",
                    to: "/verification?status=REJECTED",
                  },
                ]}
              />

              <BreakdownCard
                title="Parcels Pipeline"
                loading={loading}
                rows={[
                  {
                    label: "Dispatched to Riders",
                    value: stats.dispatched,
                    icon: "send",
                    iconCls: "bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400",
                    to: "/parcels",
                  },
                  {
                    label: "Ready at Hub (Unassigned)",
                    value: stats.readyAtHub,
                    icon: "warehouse",
                    iconCls: "bg-slate-100 text-slate-600 dark:bg-night-head dark:text-[#b8b0a8]",
                    to: "/verification?status=VERIFIED",
                  },
                  {
                    label: "Out for Delivery",
                    value: stats.outForDelivery,
                    icon: "truck",
                    iconCls: "bg-orange-50 text-brand dark:bg-brand/15 dark:text-[#fb923c]",
                    to: "/parcels?status=In%20Transit",
                  },
                  {
                    label: "Rescheduled Re-attempts",
                    value: stats.rescheduled,
                    icon: "calendar-days",
                    iconCls: "bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400",
                    to: "/parcels",
                  },
                ]}
              />

              <BreakdownCard
                title="Delivery Performance"
                loading={loading}
                rows={[
                  {
                    label: "Successfully Delivered",
                    value: stats.delivered,
                    icon: "package-check",
                    iconCls: "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400",
                    to: "/parcels?status=Delivered",
                  },
                  {
                    label: "Active In Transit",
                    value: stats.activeTransit,
                    icon: "navigation",
                    iconCls: "bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400",
                    to: "/parcels?status=In%20Transit",
                  },
                  {
                    label: "Failed / Return to Hub",
                    value: stats.returnFailed,
                    icon: "undo-2",
                    iconCls: "bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400",
                    to: "/parcels?status=Failed%20%2F%20Return%20to%20Hub",
                  },
                ]}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
