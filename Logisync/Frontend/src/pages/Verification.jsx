import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Topbar from "../components/Topbar.jsx";
import { StatCard, StatGrid } from "../components/portal.jsx";
import ScanPanel from "../components/qr/ScanPanel.jsx";
import { EmptyState, Modal, TableSkeleton } from "../components/ui.jsx";
import {
  CachedDataNotice,
  LoadErrorState,
  OfflineState,
  ParcelCardListSkeleton,
  ShipmentDetailSkeleton,
  SkeletonBlock,
} from "../components/Skeletons.jsx";
import { useNetworkResource } from "../hooks/useNetworkResource.js";
import { btnDanger, btnGhost, btnPrimary, inputCls, panel, stickyThead, tableScroll, td, textareaCls, th } from "../components/styles.js";
import StatusBadge from "../components/StatusBadge.jsx";
import CoordinatorRthModal from "../components/coordinator/CoordinatorRthModal.jsx";
import {
  decideDiscreetHandling,
  decideParcel,
  findParcel,
  getCoordinatorParcel,
  getVideoUrl,
  listParcels,
  scanUnifiedQr,
  verifyCoordinatorRthQrScan,
} from "../services/parcelService.js";
import { logAction } from "../store/audit.js";
import { toast } from "../store/toast.js";
import { formatDate, formatSize } from "../utils/format.js";
import { statusInfo } from "../utils/parcelStatus.js";
import { getParcelAddress } from "../store/customers.js";
import Icon from "../components/Icon.jsx";
import Pagination from "../components/Pagination.jsx";
import { FilterSelect, SearchFilterBar, SearchInput } from "../components/SearchFilterBar.jsx";

const PAGE_SIZE = 10;
const FILTERS = [
  "ALL",
  "VIDEO_SUBMITTED",
  "VERIFIED",
  "REJECTED",
];

function isVerificationFailedParcel(p) {
  if (!p) return false;
  return (
    String(p.status || "").toUpperCase() === "REJECTED" ||
    String(p.verification_status || "").toUpperCase() === "REJECTED"
  );
}

function isReturnToHubParcel(p) {
  if (!p) return false;
  const status = String(p.status || "").toUpperCase();
  const deliveryStatus = String(p.delivery_status || "").toUpperCase();
  if (status === "DELIVERED" || deliveryStatus === "DELIVERED" || Boolean(p.delivered_at)) {
    return false;
  }
  if (
    (status === "RESCHEDULED" || Boolean(p.rescheduled)) &&
    status !== "RETURN_TO_HUB" &&
    status !== "RTH_PENDING" &&
    status !== "RTH_CONFIRMED"
  ) {
    return false;
  }
  const rthStatus = String(p.rth_status || "").toUpperCase();
  return (
    status === "RETURN_TO_HUB" ||
    status === "RTH_PENDING" ||
    status === "RTH_CONFIRMED" ||
    rthStatus === "PENDING" ||
    rthStatus === "PENDING_CONFIRMATION" ||
    rthStatus === "CONFIRMED" ||
    Boolean(p.return_to_hub || p.returnToHub)
  );
}

function DiscreetStatusBadge({ discreteItem, discreetStatus }) {
  if (!discreteItem && (!discreetStatus || discreetStatus === "NOT_REQUESTED")) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#f3f4f6] px-2.5 py-0.5 text-[11px] font-semibold text-[#6b7280] dark:bg-night-head dark:text-[#b8b0a8]">
        No
      </span>
    );
  }
  const status = discreetStatus || (discreteItem ? "PENDING_REVIEW" : "NOT_REQUESTED");
  if (status === "APPROVED") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#eaf8ef] px-2.5 py-0.5 text-[11px] font-semibold text-[#1f7f4a] dark:bg-[#29945a]/20 dark:text-[#8fd6ae]">
        <Icon name="shield-check" className="text-[10px]" /> Discreet: Approved
      </span>
    );
  }
  if (status === "REJECTED") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#fdecec] px-2.5 py-0.5 text-[11px] font-semibold text-[#c53030] dark:bg-[#d94a4a]/20 dark:text-[#f5a3a3]">
        <Icon name="circle-x" className="text-[10px]" /> Discreet: Rejected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#fff4e5] px-2.5 py-0.5 text-[11px] font-semibold text-[#b45309] dark:bg-[#c97c10]/20 dark:text-[#f2c278]">
      <Icon name="clock" className="text-[10px]" /> Discreet: Pending Review
    </span>
  );
}

const VERIFICATION_STEPS = [
  ["package", "Review Parcel & Category Details", "Select a parcel from the queue or scan its QR code to inspect the seller's declared contents, shop category, and recipient info."],
  ["video", "Inspect Packing Video Proof", "Watch the submitted packing video carefully. For Discreet parcels, verify external packaging and sealing only — product exposure is not required."],
  ["circle-check", "Make a Verification Decision", "Approve (Verify) to clear the parcel for rider custody, Request Re-upload if the video is unclear, or Reject (permanent — rejected parcels cannot proceed to delivery)."],
  ["qr-code", "Scan Physical QR for Return to Hub", "For returned parcels awaiting arrival at the hub, physically scan the parcel's QR code with your camera to confirm Return to Hub receipt."],
];

export default function Verification() {
  const [params] = useSearchParams();
  const urlStatus = params.get("status");
  const initialFilter = FILTERS.includes(urlStatus) ? urlStatus : "VIDEO_SUBMITTED";

  const [filter, setFilter] = useState(initialFilter);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [scanOpen, setScanOpen] = useState(params.get("scan") === "1");
  const [looking, setLooking] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const [rthModalParcel, setRthModalParcel] = useState(null);
  const [instructionsOpen, setInstructionsOpen] = useState(false);

  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");

  const [videoId, setVideoId] = useState(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoError, setVideoError] = useState("");
  const urlRef = useRef("");

  const [remarks, setRemarks] = useState("");
  const [remarksError, setRemarksError] = useState("");
  const [deciding, setDeciding] = useState(false);

  const [discreetRemarks, setDiscreetRemarks] = useState("");
  const [discreetBusy, setDiscreetBusy] = useState(false);

  useEffect(() => setFilter(initialFilter), [initialFilter]);

  const {
    data: parcels,
    loading,
    error,
    offlineEmpty,
    isStaleOffline,
    cachedAt,
    reload: load,
  } = useNetworkResource(
    "coordinator-verification-parcels",
    async () => {
      const list = await listParcels();
      return Array.isArray(list) ? list : [];
    },
    { initialData: [] }
  );

  const verificationParcels = useMemo(
    () => parcels.filter((p) => !isReturnToHubParcel(p)),
    [parcels]
  );

  const count = (s) => verificationParcels.filter((p) => p.status === s).length;
  const failedStayAtHubCount = verificationParcels.filter(isVerificationFailedParcel).length;

  const filterLabel = (f) => {
    if (f === "ALL") return "All statuses";
    if (f === "VIDEO_SUBMITTED") return "Under verification";
    if (f === "VERIFIED") return "Verified";
    if (f === "REJECTED") return "Failed / Stay at Hub";
    return statusInfo(f).label;
  };

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return verificationParcels.filter((p) => {
      const matchesFilter =
        filter === "ALL"
          ? true
          : filter === "REJECTED"
          ? isVerificationFailedParcel(p)
          : p.status === filter;

      if (!matchesFilter) return false;
      if (!q) return true;
      return [
        p.parcel_id,
        p.transaction_number,
        p.seller_name,
        p.receiver_name,
        p.content_category,
        p.contents,
      ].some((v) => String(v || "").toLowerCase().includes(q));
    });
  }, [verificationParcels, filter, search]);

  useEffect(() => setPage(1), [filter, search]);
  const visible = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const releaseVideo = () => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = "";
    setVideoUrl("");
  };

  const playVideo = async (id) => {
    releaseVideo();
    setVideoId(id);
    setVideoError("");
    setVideoLoading(true);
    try {
      const url = await getVideoUrl(id);
      urlRef.current = url;
      setVideoUrl(url);
    } catch (e) {
      setVideoError(e.message);
    } finally {
      setVideoLoading(false);
    }
  };
  useEffect(() => releaseVideo, []);

  const applyDetail = (data) => {
    setDetail(data);
    setRemarks("");
    setRemarksError("");
    setDiscreetRemarks(data?.parcel?.discreet_review_remarks || "");
    const latest = data.videos?.[0];
    if (latest) playVideo(latest.video_id);
    else {
      releaseVideo();
      setVideoId(null);
    }
  };

  const openParcel = async (loader) => {
    setOpen(true);
    setDetail(null);
    setDetailError("");
    setDetailLoading(true);
    releaseVideo();
    setVideoId(null);
    try {
      applyDetail(await loader());
    } catch (e) {
      setDetailError(e.message);
    } finally {
      setDetailLoading(false);
    }
  };

  const review = (p) => openParcel(() => getCoordinatorParcel(p.parcel_id));

  const onScanValue = async (value, source = "manual") => {
    setLooking(true);
    setLookupError("");
    try {
      const res = await scanUnifiedQr(value);
      if (res?.success) {
        if (res.action === "CONFIRM_RTH") {
          if (source !== "camera") {
            setLookupError(
              "Physical QR scan via camera is required to confirm Return to Hub arrival. Manual entry is not permitted."
            );
            return;
          }
          const scanRes = await verifyCoordinatorRthQrScan(value);
          if (scanRes?.success && scanRes?.scan_proof_token) {
            setScanOpen(false);
            setRthModalParcel({
              parcel: scanRes.parcel || res.parcel,
              scanProofToken: scanRes.scan_proof_token,
              scannedAt: scanRes.scanned_at,
            });
            return;
          }
          setLookupError(scanRes?.message || "Failed to verify physical QR scan for Return to Hub.");
          return;
        }
        if (res.action === "RTH_ALREADY_CONFIRMED") {
          setScanOpen(false);
          setRthModalParcel({
            parcel: res.parcel,
            scanProofToken: "",
            scannedAt: "",
          });
          return;
        }
      }
      const data = await findParcel(value, "coordinator");
      setScanOpen(false);
      setOpen(true);
      setDetailError("");
      applyDetail(data);
    } catch (e) {
      setLookupError(e.message || "Failed to scan parcel QR.");
    } finally {
      setLooking(false);
    }
  };

  const close = () => {
    setOpen(false);
    releaseVideo();
  };

  const handleDiscreetDecision = async (decision) => {
    if (!detail?.parcel) return;
    const id = detail.parcel.parcel_id;
    if (decision === "REJECT" && !discreetRemarks.trim()) {
      toast("Please provide a short note explaining why the discreet request is rejected.", "error");
      return;
    }
    setDiscreetBusy(true);
    try {
      await decideDiscreetHandling(id, decision, discreetRemarks.trim());
      logAction({
        category: "Discreet Verification",
        action: decision === "APPROVE" ? "Approved discreet handling" : "Rejected discreet handling",
        target: id,
        detail: discreetRemarks.trim(),
      });
      toast(
        decision === "APPROVE"
          ? `Discreet handling approved for ${id}`
          : `Discreet handling rejected for ${id}`
      );
      applyDetail(await getCoordinatorParcel(id));
      load();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setDiscreetBusy(false);
    }
  };

  const decide = async (action, label) => {
    const needsRemarks = action !== "verify";
    if (needsRemarks && !remarks.trim()) return setRemarksError("Please write remarks so the seller knows why.");
    setDeciding(true);
    try {
      const id = detail.parcel.parcel_id;
      await decideParcel(id, action, remarks.trim());
      logAction({ category: "Verification", action: label, target: id, detail: remarks.trim() });
      toast(`${label}: ${id}`);
      applyDetail(await getCoordinatorParcel(id));
      load();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setDeciding(false);
    }
  };

  const p = detail?.parcel;
  const canDecide = p?.status === "VIDEO_SUBMITTED" && detail?.videos?.length > 0;
  const categoryDisplay = p?.content_category
    ? p.content_category === "Other" && p.other_category_description
      ? `Other — ${p.other_category_description}`
      : p.content_category
    : "Unspecified";

  return (
    <>
      <Topbar title="Verification" subtitle="Review seller content declarations, discreet handling requests, and video proofs.">
        <button className={btnGhost} onClick={load}><Icon name="refresh-cw" /> Refresh</button>
        <button className={btnPrimary} onClick={() => { setScanOpen((v) => !v); setLookupError(""); }}>
          <Icon name="qr-code" /> {scanOpen ? "Close scanner" : "Scan parcel QR"}
        </button>
      </Topbar>

      {scanOpen && (
        <section className={`${panel} mb-6 p-6 sm:p-7 max-[600px]:p-4`}>
          <ScanPanel onValue={onScanValue} busy={looking} btnClass="bg-brand hover:bg-brand-dark" />
          {lookupError && (
            <p role="alert" className="mx-auto mt-4 max-w-[520px] rounded-lg bg-[#fff1f1] px-4 py-3 text-center text-sm text-[#d94a4a]">
              {lookupError}
            </p>
          )}
        </section>
      )}

      <StatGrid cols={3}>
        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === "VIDEO_SUBMITTED" ? "ALL" : "VIDEO_SUBMITTED"))}
          className="text-left w-full h-full cursor-pointer focus:outline-none rounded-2xl"
        >
          <StatCard
            label="Under verification"
            value={loading ? "…" : count("VIDEO_SUBMITTED")}
            icon="clock"
            tone="yellow"
            interactive
            active={filter === "VIDEO_SUBMITTED"}
          />
        </button>
        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === "VERIFIED" ? "ALL" : "VERIFIED"))}
          className="text-left w-full h-full cursor-pointer focus:outline-none rounded-2xl"
        >
          <StatCard
            label="Verified"
            value={loading ? "…" : count("VERIFIED")}
            icon="check"
            tone="green"
            interactive
            active={filter === "VERIFIED"}
          />
        </button>
        <button
          type="button"
          onClick={() => setFilter((prev) => (prev === "REJECTED" ? "ALL" : "REJECTED"))}
          className="text-left w-full h-full cursor-pointer focus:outline-none rounded-2xl"
        >
          <StatCard
            label="Failed / Stay at Hub"
            value={loading ? "…" : failedStayAtHubCount}
            icon="circle-x"
            tone="red"
            interactive
            active={filter === "REJECTED"}
          />
        </button>
      </StatGrid>

      <section className={`${panel} overflow-hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f3e4da] bg-[#fff5ee] px-6 py-3.5 dark:border-night-line dark:bg-night-head max-[600px]:px-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-6 w-6 items-center justify-center rounded-md bg-brand text-[12px] text-white">
              <Icon name="circle-check" />
            </span>
            <h2 className="text-[15.5px] font-bold text-[#27364f] dark:text-[#f1eeeb]">
              Verification Queue
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setInstructionsOpen(true)}
            className={`${btnGhost} !border-[#f1d5c4] !bg-[#fffaf7] !px-3 !py-1.5 !text-[12.5px] !text-brand shadow-xs hover:!border-brand hover:!bg-[#fff2ea] dark:!border-night-line dark:!bg-night-head dark:!text-[#ffb58a]`}
          >
            <Icon name="circle-help" className="text-brand" /> Instructions
          </button>
        </div>

        <div className="p-6 max-[600px]:p-4">
        <SearchFilterBar
          className="mb-4"
          hasActiveFilters={Boolean(search.trim() || filter !== "ALL")}
          onReset={() => {
            setSearch("");
            setFilter("ALL");
          }}
        >
          <SearchInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search parcel ID, transaction no., seller, receiver, category..."
            ariaLabel="Search verification queue"
          />
          <FilterSelect
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            ariaLabel="Status filter"
            icon="filter"
            active={filter !== "ALL"}
            className="min-w-[220px]"
          >
            {FILTERS.map((f) => <option key={f} value={f}>{filterLabel(f)}</option>)}
          </FilterSelect>
        </SearchFilterBar>

        {isStaleOffline && <CachedDataNotice updatedAt={cachedAt} />}
        {error && !offlineEmpty && (
          <div className="mb-4">
            <LoadErrorState compact title="Unable to load verification queue" message={error} onRetry={load} />
          </div>
        )}

        {/* Desktop & Tablet Table */}
        <div className={`hidden min-[701px]:block ${tableScroll}`}>
          <table className="w-full min-w-[860px] border-collapse">
            <thead className={stickyThead}>
              <tr>
                {[
                  "Parcel ID",
                  "Transaction no.",
                  "Seller",
                  "Declared Category",
                  "Discreet Request",
                  "Status",
                  "Updated",
                  "",
                ].map((h) => (
                  <th key={h} className={th}>{h}</th>
                ))}
              </tr>
            </thead>
            {loading ? (
              <TableSkeleton rows={6} cols={8} />
            ) : (
            <tbody>
              {visible.map((r) => (
                <tr key={r.parcel_id} className="hover:bg-[#fffaf7] dark:hover:bg-night-head">
                  <td className={`${td} font-mono text-[13px]`}>
                    <div>{r.parcel_id}</div>
                    {r.declaration_flagged && (
                      <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#fff1f1] px-2 py-0.5 font-sans text-[10.5px] font-bold text-[#d94a4a] dark:bg-[#d94a4a]/20 dark:text-[#f5a3a3]">
                        <Icon name="triangle-alert" className="text-[9px]" /> Flagged Declaration
                      </span>
                    )}
                  </td>
                  <td className={td}>{r.transaction_number || "—"}</td>
                  <td className={td}>
                    <strong className="block text-[13.5px] text-[#333] dark:text-[#f1eeeb]">{r.seller_name}</strong>
                    <span className="block text-[12px] text-[#888]">To: {r.receiver_name}</span>
                  </td>
                  <td className={td}>
                    <span className="block text-[13px] font-semibold text-[#27364f] dark:text-[#f1eeeb]">
                      {r.content_category || "Unspecified"}
                    </span>
                    <span className="block max-w-[190px] truncate text-[12px] text-[#888]">
                      {r.contents || "—"}
                    </span>
                  </td>
                  <td className={td}>
                    <DiscreetStatusBadge
                      discreteItem={r.discrete_item}
                      discreetStatus={r.discreet_status}
                    />
                  </td>
                  <td className={td}>
                    <StatusBadge
                      status={r.status}
                      label={isVerificationFailedParcel(r) ? "Failed / Stay at Hub" : undefined}
                    />
                  </td>
                  <td className={`${td} whitespace-nowrap text-[#999]`}>{formatDate(r.updated_at)}</td>
                  <td className={`${td} text-right`}><button className={btnGhost} onClick={() => review(r)}>Review</button></td>
                </tr>
              ))}
            </tbody>
            )}
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="min-[701px]:hidden space-y-3">
          {loading && <ParcelCardListSkeleton count={4} label="Loading verification queue" />}
          {!loading && offlineEmpty && (
            <OfflineState compact title="Verification queue unavailable offline" text="Reconnect to review parcels waiting for verification." onRetry={load} />
          )}
          {!loading && !offlineEmpty && visible.map((r) => (
            <article key={r.parcel_id} className="rounded-xl border border-[#eee] bg-[#fcfcfd] p-4 dark:border-night-line dark:bg-night-head">
              <div className="flex items-center justify-between gap-2">
                <span className="block min-w-0 truncate font-mono text-[11px] text-[#999]">{r.parcel_id}</span>
                <span className="shrink-0 whitespace-nowrap text-right">
                  <StatusBadge
                    status={r.status}
                    label={isVerificationFailedParcel(r) ? "Failed / Stay at Hub" : undefined}
                  />
                </span>
              </div>
              <strong className="mt-0.5 block min-w-0 break-all text-[15px] font-bold text-[#27364f] dark:text-[#f1eeeb]">
                #{r.transaction_number || r.parcel_id}
              </strong>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <DiscreetStatusBadge
                  discreteItem={r.discrete_item}
                  discreetStatus={r.discreet_status}
                />
                {r.declaration_flagged && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#fff1f1] px-2.5 py-0.5 text-[11px] font-bold text-[#d94a4a]">
                    <Icon name="triangle-alert" className="text-[10px]" /> Flagged Declaration
                  </span>
                )}
              </div>
              <div className="mt-3 space-y-1 text-[13px] text-[#555] dark:text-[#d1c9c2]">
                <p>Seller: <strong className="text-[#333] dark:text-[#f1eeeb]">{r.seller_name}</strong></p>
                <p>Receiver: <strong className="text-[#333] dark:text-[#f1eeeb]">{r.receiver_name}</strong></p>
                <p>Category: <strong className="text-[#333] dark:text-[#f1eeeb]">{r.content_category || "Unspecified"}</strong> ({r.contents || "—"})</p>
              </div>
              <div className="mt-3.5 flex items-center justify-between border-t border-[#eee] pt-3 text-[12px] dark:border-night-line">
                <span className="text-[#999]">{formatDate(r.updated_at)}</span>
                <button onClick={() => review(r)} className="rounded-lg bg-brand px-3.5 py-1.5 text-[12.5px] font-bold text-white">
                  Review
                </button>
              </div>
            </article>
          ))}
        </div>

        {!loading && offlineEmpty && (
          <div className="hidden min-[701px]:block pt-4">
            <OfflineState compact title="Verification queue unavailable offline" text="Reconnect to review parcels waiting for verification." onRetry={load} />
          </div>
        )}

        {!loading && !offlineEmpty && !error && rows.length === 0 && (
          <EmptyState icon="clipboard-check" title={parcels.length ? "No parcels match your filters" : "No parcels yet"} text={filter === "VIDEO_SUBMITTED" ? "Nothing is waiting for verification." : ""} />
        )}

        <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} onPage={setPage} />
        </div>
      </section>

      {/* WORKSPACE */}
      <Modal open={open} onClose={close} className="w-full max-w-[900px] max-h-[92vh] overflow-y-auto p-7 max-[600px]:p-5 dark:bg-night-panel">
        <button onClick={close} aria-label="Close" className="absolute top-[15px] right-[17px] w-8 h-8 rounded-full bg-[#f4f6f8] text-[#7c8da0] text-[21px] leading-none dark:bg-night-head">×</button>

        {detailLoading && <ShipmentDetailSkeleton />}
        {detailError && <p role="alert" className="py-10 text-center text-[#d94a4a]">{detailError}</p>}

        {p && (
          <div>
            <div className="mb-5 flex flex-wrap items-center gap-3 pr-10">
              <h2 className="text-[20px] font-bold font-mono">{p.parcel_id}</h2>
              <StatusBadge status={p.status} />
              <DiscreetStatusBadge
                discreteItem={p.discrete_item}
                discreetStatus={p.discreet_status}
              />
            </div>

            {p.declaration_flagged && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-[#f5bcbc] bg-[#fff5f5] p-4 text-[13px] text-[#9b2c2c] dark:border-[#d94a4a]/40 dark:bg-[#d94a4a]/10 dark:text-[#f5a3a3]"
              >
                <strong className="flex items-center gap-2 text-[14px] font-bold">
                  <Icon name="triangle-alert" className="text-[#d94a4a]" />
                  Flagged Declaration — Requires Careful Coordinator Inspection
                </strong>
                <p className="mt-1 leading-relaxed">
                  {p.declaration_flag_reason ||
                    "This parcel declaration was flagged for potential inconsistency or non-standard discreet handling. Verify the packing video carefully before approving."}
                </p>
              </div>
            )}

            <dl className="mb-5 grid grid-cols-2 gap-4 text-[14px] max-[600px]:grid-cols-1">
              {[
                ["Transaction number", p.transaction_number],
                ["Seller", `${p.seller_name} (${p.seller_email})`],
                ["Receiver", p.receiver_name],
                ["Receiver address", getParcelAddress(p)],
                ["Receiver contact", p.receiver_contact],
                ["Created", formatDate(p.created_at)],
              ].map(([k, v]) => (
                <div key={k}><dt className="text-[12px] uppercase text-[#999]">{k}</dt><dd className="break-words font-medium">{v || "—"}</dd></div>
              ))}
            </dl>

            {/* Declared Content Category & Discreet Handling Verification Card */}
            <div className="mb-6 rounded-xl border border-[#eadfd8] bg-[#fffaf7] p-4 dark:border-night-line dark:bg-night-head">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#eadfd8] pb-2.5 dark:border-night-line">
                <h3 className="flex items-center gap-2 text-[15px] font-bold text-[#27364f] dark:text-[#f1eeeb]">
                  <Icon name="clipboard-check" className="text-brand" />
                  Content Declaration &amp; Discreet Handling Review
                </h3>
                <DiscreetStatusBadge
                  discreteItem={p.discrete_item}
                  discreetStatus={p.discreet_status}
                />
              </div>

              <div className="grid grid-cols-2 gap-4 text-[13.5px] max-[600px]:grid-cols-1">
                <div>
                  <span className="block text-[11.5px] font-semibold uppercase text-[#888]">
                    Declared Item Category
                  </span>
                  <strong className="mt-0.5 block text-[#27364f] dark:text-[#f1eeeb]">
                    {categoryDisplay}
                  </strong>
                </div>
                <div>
                  <span className="block text-[11.5px] font-semibold uppercase text-[#888]">
                    {p.content_category === "Discreet" || p.discrete_item
                      ? "General Item Category Description"
                      : "Item Description / Contents"}
                  </span>
                  <strong className="mt-0.5 block text-[#27364f] dark:text-[#f1eeeb]">
                    {p.contents || "—"}
                  </strong>
                </div>
                <div>
                  <span className="block text-[11.5px] font-semibold uppercase text-[#888]">
                    Quantity
                  </span>
                  <strong className="mt-0.5 block text-[#27364f] dark:text-[#f1eeeb]">
                    {p.quantity ?? 1}
                  </strong>
                </div>
                <div>
                  <span className="block text-[11.5px] font-semibold uppercase text-[#888]">
                    Discreet Privacy Mode
                  </span>
                  <strong className="mt-0.5 block text-[#27364f] dark:text-[#f1eeeb]">
                    {p.content_category === "Discreet" || p.discrete_item ? "Yes (Exclusive Discreet Shop)" : "No"}
                  </strong>
                </div>
                <div>
                  <span className="block text-[11.5px] font-semibold uppercase text-[#888]">
                    Parcel Verification Status
                  </span>
                  <strong className="mt-0.5 block text-[#27364f] dark:text-[#f1eeeb]">
                    {statusInfo(p.status).label}
                  </strong>
                </div>
              </div>

              {(p.content_category === "Discreet" || p.discrete_item) && (
                <div className="mt-4 rounded-xl border border-purple-200 bg-purple-50 p-3.5 text-[12.5px] leading-relaxed text-purple-900 dark:border-purple-500/30 dark:bg-purple-950/30 dark:text-purple-200">
                  <div className="flex items-start gap-2.5">
                    <Icon name="shield-check" className="mt-0.5 shrink-0 text-purple-600 dark:text-purple-300" />
                    <div>
                      <strong className="block font-extrabold">
                        Discreet Parcel Verification Guideline (Packaging &amp; Sealing Only)
                      </strong>
                      <p className="mt-0.5 text-[12px]">
                        Verify only the <strong>external packaging and sealing evidence</strong> in the submitted video. Do <strong>not</strong> require the seller to expose or disclose the actual product.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {p.discrete_item && p.content_category !== "Discreet" && p.discreet_status === "PENDING_REVIEW" && (
                <div className="mt-4 border-t border-[#eadfd8] pt-3.5 dark:border-night-line">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="discreet-remarks" className="text-[12.5px] font-semibold text-[#555] dark:text-[#d1c9c2]">
                      Legacy Discreet Request Note{" "}
                      <span className="font-normal text-[#888]">(required if rejecting discreet handling)</span>
                    </label>
                    {p.discreet_reviewed_at && (
                      <span className="text-[11.5px] text-[#888]">
                        Last reviewed {formatDate(p.discreet_reviewed_at)}
                        {p.discreet_reviewer_name ? ` by ${p.discreet_reviewer_name}` : ""}
                      </span>
                    )}
                  </div>
                  <input
                    id="discreet-remarks"
                    type="text"
                    value={discreetRemarks}
                    onChange={(e) => setDiscreetRemarks(e.target.value)}
                    placeholder="e.g. Packaging and sealing verified."
                    className={`${inputCls} mb-3 bg-white dark:bg-night-panel`}
                  />
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={discreetBusy}
                      onClick={() => handleDiscreetDecision("APPROVE")}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#29945a] px-3.5 py-2 text-[12.5px] font-bold text-white transition hover:bg-[#217a49] disabled:opacity-50"
                    >
                      <Icon name="user-check" /> Approve Discreet Request
                    </button>
                    <button
                      type="button"
                      disabled={discreetBusy}
                      onClick={() => handleDiscreetDecision("REJECT")}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#d94747] px-3.5 py-2 text-[12.5px] font-bold text-white transition hover:bg-[#b83737] disabled:opacity-50"
                    >
                      <Icon name="circle-x" /> Reject Discreet Request
                    </button>
                  </div>
                </div>
              )}
            </div>

            <h3 className="mb-2 text-[15px] font-bold">Video proof</h3>
            {detail.videos.length === 0 ? (
              <p className="mb-5 rounded-lg bg-[#f7f7f7] p-4 text-[14px] text-[#888] dark:bg-night-head">The seller has not uploaded a video yet.</p>
            ) : (
              <div className="mb-5">
                <div className="mb-2 flex flex-wrap gap-2">
                  {detail.videos.map((v, i) => (
                    <button key={v.video_id} onClick={() => playVideo(v.video_id)} className={`${videoId === v.video_id ? "border-brand text-brand" : "border-[#e5e5e5] text-[#777]"} rounded-lg border px-3 py-1.5 text-[13px]`}>
                      {i === 0 ? "Latest" : `Older #${detail.videos.length - i}`} · {formatDate(v.uploaded_at)}
                    </button>
                  ))}
                </div>
                {videoLoading && <SkeletonBlock className="h-[260px] w-full rounded-xl" />}
                {videoError && <p role="alert" className="rounded-lg bg-[#fff1f1] px-4 py-3 text-[14px] text-[#d94a4a]">{videoError}</p>}
                {videoUrl && <video key={videoUrl} src={videoUrl} controls className="max-h-[360px] w-full rounded-xl bg-black" />}
                {videoId && (() => { const v = detail.videos.find((x) => x.video_id === videoId); return v ? <p className="mt-1 text-[12px] text-[#999]">{v.file_name} · {formatSize(v.file_size)}</p> : null; })()}
              </div>
            )}

            {detail.declaration_history?.length > 0 && (
              <div className="mb-5">
                <h3 className="mb-2 text-[15px] font-bold">Declaration &amp; Discreet Audit History</h3>
                <ul className="space-y-2 text-[12.5px]">
                  {detail.declaration_history.map((h) => (
                    <li key={h.log_id} className="rounded-lg bg-[#f7f7f7] p-3 dark:bg-night-head">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong>{h.action}</strong>
                        <span className="text-[#888]">
                          {h.actor_name} ({h.actor_role}) · {formatDate(h.created_at)}
                        </span>
                      </div>
                      {h.detail && <p className="mt-1 text-[#666] dark:text-[#d1c9c2]">{h.detail}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {detail.verification_records.length > 0 && (
              <div className="mb-5">
                <h3 className="mb-2 text-[15px] font-bold">Decision history</h3>
                <ul className="space-y-2 text-[13px]">
                  {detail.verification_records.map((r) => (
                    <li key={r.verification_id} className="rounded-lg bg-[#f7f7f7] p-3 dark:bg-night-head">
                      <strong>{r.decision.replace("_", " ")}</strong> by {r.coordinator_name} · {formatDate(r.verified_at)}
                      {r.remarks && <p className="mt-1 whitespace-pre-wrap text-[#777]">{r.remarks}</p>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {canDecide ? (
              <div>
                <label htmlFor="remarks" className="mb-1.5 block text-[13px] font-semibold">Remarks <span className="font-normal text-[#999]">(required for reject)</span></label>
                <textarea id="remarks" rows={3} value={remarks} onChange={(e) => { setRemarks(e.target.value); setRemarksError(""); }} className={textareaCls} placeholder="e.g. The video is too dark. Parcel rejected due to unclear sealing proof." />
                {remarksError && <p role="alert" className="mt-1 text-[13px] text-[#d94a4a]">{remarksError}</p>}
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <button disabled={deciding} className={btnPrimary} onClick={() => decide("verify", "Verified parcel")}><Icon name="check" /> Verify Parcel</button>
                  <button disabled={deciding} className={btnDanger} onClick={() => decide("reject", "Rejected parcel")}><Icon name="circle-x" /> Reject Parcel</button>
                </div>
              </div>
            ) : p.status === "REJECTED" ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-[13px] text-red-800 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
                <strong className="flex items-center gap-1.5 font-bold">
                  <Icon name="circle-x" />
                  Permanently Rejected
                </strong>
                <p className="mt-1 text-[12.5px]">
                  This parcel&apos;s status remains permanently <strong>Rejected</strong>. It remains at the hub, is blocked from rider custody and delivery, and cannot be edited, re-uploaded, or converted into another status.
                </p>
              </div>
            ) : (
              <p className="rounded-lg bg-[#f7f7f7] p-3 text-[13px] text-[#888] dark:bg-night-head">
                {p.status === "VIDEO_SUBMITTED" ? "No video to review." : `No decision needed. Current status: ${statusInfo(p.status).label}.`}
              </p>
            )}

            <div className="mt-5 text-right">
              <Link to={`/messages?contact=${p.seller_id}`} onClick={close} className="text-[14px] text-brand hover:underline"><Icon name="message-circle" className="mr-1" />Message seller</Link>
            </div>
          </div>
        )}
      </Modal>

      {rthModalParcel?.parcel && (
        <CoordinatorRthModal
          parcel={rthModalParcel.parcel}
          scanProofToken={rthModalParcel.scanProofToken}
          scannedAt={rthModalParcel.scannedAt}
          open={!!rthModalParcel?.parcel}
          onClose={() => setRthModalParcel(null)}
          onConfirmed={() => {
            load();
          }}
        />
      )}

      {/* Instructions Modal */}
      <Modal
        open={instructionsOpen}
        onClose={() => setInstructionsOpen(false)}
        z="z-[3600]"
        className="max-h-[85vh] w-full max-w-lg overflow-y-auto p-6 max-[600px]:p-5 dark:bg-night-panel"
      >
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-[#eee] pb-3 dark:border-night-line">
          <h2 className="text-[16px] font-bold text-[#27364f] dark:text-[#f1eeeb]">
            <Icon name="circle-help" className="mr-2 text-brand" />
            How parcel verification works
          </h2>
          <button
            type="button"
            onClick={() => setInstructionsOpen(false)}
            aria-label="Close instructions"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#777] transition hover:bg-[#f5f5f5] hover:text-[#222] dark:text-[#b8b0a8] dark:hover:bg-night-head dark:hover:text-white"
          >
            <Icon name="x" className="text-base" />
          </button>
        </div>

        <ol className="space-y-4">
          {VERIFICATION_STEPS.map(([icon, title, desc], i) => (
            <li key={title} className="flex items-start gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#fff5ee] text-brand dark:bg-brand/15">
                <Icon name={icon} className="text-[15px]" />
              </span>
              <div className="min-w-0">
                <p className="text-[13.5px] font-bold text-[#27364f] dark:text-[#f1eeeb]">
                  {i + 1}. {title}
                </p>
                <p className="mt-0.5 text-[12.5px] leading-relaxed text-[#64748b] dark:text-[#b8b0a8]">
                  {desc}
                </p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-5 flex justify-end border-t border-[#eee] pt-4 dark:border-night-line">
          <button
            type="button"
            onClick={() => setInstructionsOpen(false)}
            className={btnPrimary}
          >
            Got it
          </button>
        </div>
      </Modal>
    </>
  );
}
