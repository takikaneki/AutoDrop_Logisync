import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import Topbar from "../components/Topbar.jsx";
import StatusBadge from "../components/StatusBadge.jsx";
import { btnGhost, btnPrimary, panel } from "../components/styles.js";
import { api } from "../api.js";
import { getVideoUrl } from "../services/parcelService.js";
import { formatDate, formatSize } from "../utils/format.js";
import Icon from "../components/Icon.jsx";

function formatDateTime(ts) {
  if (!ts) return "—";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return String(ts);
  return d.toLocaleString("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function DuplicateClaimReview() {
  const { alertId } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState(null);

  const [videoUrl, setVideoUrl] = useState("");
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState("");
  const videoUrlRef = useRef("");

  const releaseVideoUrl = () => {
    if (videoUrlRef.current) {
      URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = "";
    }
    setVideoUrl("");
  };

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError("");
    releaseVideoUrl();
    setVideoError("");
    try {
      const res = await api(`/notifications/duplicate-claims/${encodeURIComponent(alertId)}`);
      setDetail(res);
      // Mark read on server without deleting
      api(`/notifications/duplicate-claims/${encodeURIComponent(alertId)}/read`, {
        method: "PATCH",
      }).catch(() => {});

      const latestVideo = res?.originalRegistration?.videos?.[0];
      if (latestVideo?.video_id) {
        setVideoLoading(true);
        try {
          const blobUrl = await getVideoUrl(latestVideo.video_id);
          videoUrlRef.current = blobUrl;
          setVideoUrl(blobUrl);
        } catch (vErr) {
          setVideoError(vErr?.message || "Unable to load video proof preview.");
        } finally {
          setVideoLoading(false);
        }
      }
    } catch (err) {
      setError(err?.message || "Failed to load duplicate scan alert.");
    } finally {
      setLoading(false);
    }
  }, [alertId]);

  useEffect(() => {
    loadDetail();
    return () => releaseVideoUrl();
  }, [loadDetail]);

  const alert = detail?.alert;
  const orig = detail?.originalRegistration;
  const dup = detail?.duplicateAttempt;

  return (
    <>
      <Topbar
        title="Duplicate Scan Warning"
        subtitle="Review both seller accounts involved and coordinate directly via Messages."
      >
        <button type="button" onClick={() => navigate("/notifications")} className={btnGhost}>
          <Icon name="arrow-left" /> Back to Notifications
        </button>
      </Topbar>

      {loading ? (
        <div className={`${panel} p-8 text-center text-sm text-slate-500`}>
          <Icon name="loader-2" className="mr-2 animate-spin text-brand" />
          Loading warning details...
        </div>
      ) : error || !alert ? (
        <div className={`${panel} p-8 text-center`}>
          <p className="text-sm font-semibold text-red-600">{error || "Duplicate scan alert not found."}</p>
          <button type="button" onClick={() => navigate("/notifications")} className={`${btnGhost} mt-4`}>
            Return to Notifications
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Top Warning Banner */}
          <section className={`${panel} border-l-4 border-l-red-500 p-5 sm:p-6`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-red-100 text-lg text-red-600 dark:bg-red-950/50 dark:text-red-400">
                  <Icon name="triangle-alert" />
                </span>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[17px] font-extrabold text-slate-900 dark:text-white">
                      {alert.title}
                    </h2>
                    <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-700 dark:border-red-800/40 dark:bg-red-950/40 dark:text-red-300">
                      Warning
                    </span>
                    {alert.attemptCount > 1 && (
                      <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-extrabold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                        {alert.attemptCount} attempts grouped
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[13.5px] text-slate-600 dark:text-[#d1c9c2]">{alert.body}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-[12px] font-semibold text-slate-500 dark:text-[#a8a098]">
                    <span className="inline-flex items-center gap-1 font-mono font-extrabold text-brand">
                      <Icon name="barcode" className="text-[13px]" />
                      {alert.transactionNumber}
                    </span>
                    <span>•</span>
                    <span>Latest attempt: {formatDateTime(alert.lastAttemptAt)}</span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => navigate("/messages")}
                className={`${btnPrimary} shrink-0`}
              >
                <Icon name="message-circle" /> See Messages
              </button>
            </div>
          </section>

          {/* Side-by-Side Comparison: Original Registration vs Duplicate Scan Attempt */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* LEFT: Original Registration (Seller A) */}
            <section className={`${panel} flex flex-col p-5 sm:p-6`}>
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3 dark:border-night-line">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-300">
                    <Icon name="store" />
                  </span>
                  <div>
                    <h3 className="text-[15px] font-extrabold text-slate-900 dark:text-white">
                      Original Registration
                    </h3>
                    <p className="text-[12px] text-slate-500">Seller who first registered this transaction number</p>
                  </div>
                </div>
                {orig?.parcel?.status && <StatusBadge status={orig.parcel.status} />}
              </div>

              <dl className="grid grid-cols-2 gap-3 text-[13px]">
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Seller</dt>
                  <dd className="mt-0.5 font-bold text-slate-900 dark:text-white">{orig?.sellerName || "—"}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Shop Name</dt>
                  <dd className="mt-0.5 font-bold text-slate-900 dark:text-white">{orig?.shopName || "—"}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Parcel ID</dt>
                  <dd className="mt-0.5 font-mono font-bold text-brand">
                    {orig?.parcel?.parcel_id ? (
                      <Link to={`/parcels/${encodeURIComponent(orig.parcel.parcel_id)}`} className="hover:underline">
                        {orig.parcel.parcel_id}
                      </Link>
                    ) : (
                      alert.originalParcelId || "—"
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Registered At</dt>
                  <dd className="mt-0.5 font-semibold text-slate-700 dark:text-[#d1c9c2]">
                    {formatDateTime(orig?.parcel?.created_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Verification Status</dt>
                  <dd className="mt-0.5 font-semibold text-slate-700 dark:text-[#d1c9c2]">
                    {orig?.parcel?.verification_status || "PENDING"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Declared Contents</dt>
                  <dd className="mt-0.5 font-semibold text-slate-700 dark:text-[#d1c9c2]">
                    {orig?.parcel?.contents || "—"}
                  </dd>
                </div>
              </dl>

              {/* Video Proof Preview (if submitted by original seller) */}
              <div className="mt-5 border-t border-slate-100 pt-4 dark:border-night-line">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[12px] font-extrabold uppercase tracking-wider text-slate-500">
                    Packing Video Proof
                  </span>
                  {orig?.videos?.[0] && (
                    <span className="text-[11.5px] text-slate-400">
                      {formatSize(orig.videos[0].file_size)} · {formatDate(orig.videos[0].uploaded_at)}
                    </span>
                  )}
                </div>
                {videoLoading ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500 dark:border-night-line dark:bg-night-head">
                    <Icon name="loader-2" className="mr-1.5 animate-spin text-brand" />
                    Loading video proof...
                  </div>
                ) : videoUrl ? (
                  <video
                    src={videoUrl}
                    controls
                    playsInline
                    className="max-h-[260px] w-full rounded-xl bg-black object-contain"
                  />
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/80 p-4 text-center text-xs text-slate-500 dark:border-night-line dark:bg-night-head">
                    <Icon name="video" className="mr-1.5 text-slate-400" />
                    {videoError || "No packing video uploaded yet."}
                  </div>
                )}
              </div>
            </section>

            {/* RIGHT: Duplicate Scan Attempt (Seller B) */}
            <section className={`${panel} flex flex-col p-5 sm:p-6`}>
              <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3 dark:border-night-line">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-300">
                    <Icon name="triangle-alert" />
                  </span>
                  <div>
                    <h3 className="text-[15px] font-extrabold text-slate-900 dark:text-white">
                      Duplicate Scan Attempt
                    </h3>
                    <p className="text-[12px] text-slate-500">Registration blocked — no parcel created or modified</p>
                  </div>
                </div>
                <span className="rounded-full bg-red-100 px-2.5 py-1 text-[11px] font-extrabold text-red-700 dark:bg-red-950/50 dark:text-red-300">
                  Blocked
                </span>
              </div>

              <dl className="grid grid-cols-2 gap-3 text-[13px]">
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Scanning Seller</dt>
                  <dd className="mt-0.5 font-bold text-slate-900 dark:text-white">{dup?.sellerName || "—"}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Shop Name</dt>
                  <dd className="mt-0.5 font-bold text-slate-900 dark:text-white">{dup?.shopName || "—"}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Email</dt>
                  <dd className="mt-0.5 break-all font-semibold text-slate-700 dark:text-[#d1c9c2]">
                    {dup?.email || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Contact</dt>
                  <dd className="mt-0.5 font-semibold text-slate-700 dark:text-[#d1c9c2]">
                    {dup?.phone || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">First Attempt</dt>
                  <dd className="mt-0.5 font-semibold text-slate-700 dark:text-[#d1c9c2]">
                    {formatDateTime(dup?.firstAttemptAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Attempts</dt>
                  <dd className="mt-0.5 font-extrabold text-red-600 dark:text-red-400">
                    {dup?.attemptCount || 1}×
                  </dd>
                </div>
              </dl>

              {Array.isArray(dup?.attemptTimestamps) && dup.attemptTimestamps.length > 0 && (
                <div className="mt-5 border-t border-slate-100 pt-4 dark:border-night-line">
                  <span className="block text-[12px] font-extrabold uppercase tracking-wider text-slate-500">
                    Attempt History
                  </span>
                  <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto text-[12px] text-slate-600 dark:text-[#c7bfb7]">
                    {dup.attemptTimestamps.map((t, idx) => (
                      <li key={`${t}-${idx}`} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 dark:bg-night-head">
                        <span className="font-semibold">Attempt #{idx + 1}</span>
                        <span>{formatDateTime(t)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </div>

          {/* Direct Messages Footer Card */}
          <section className={`${panel} flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6`}>
            <div>
              <h3 className="text-[15px] font-extrabold text-slate-900 dark:text-white">
                Contact the Sellers Directly
              </h3>
              <p className="mt-0.5 text-[12.5px] text-slate-500">
                Open Messages to coordinate directly with both sellers and settle this duplicate scan alert.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate("/messages")}
              className={btnPrimary}
            >
              <Icon name="message-circle" /> See Messages
            </button>
          </section>
        </div>
      )}
    </>
  );
}
