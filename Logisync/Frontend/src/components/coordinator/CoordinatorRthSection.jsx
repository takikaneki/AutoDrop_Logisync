import { useEffect, useState } from "react";
import StatusBadge from "../StatusBadge.jsx";
import CoordinatorRthModal from "./CoordinatorRthModal.jsx";
import QrScanner from "../qr/QrScanner.jsx";
import Pagination from "../Pagination.jsx";
import { EmptyState, Modal, TableSkeleton } from "../ui.jsx";
import {
  CachedDataNotice,
  LoadErrorState,
  OfflineState,
  ParcelCardListSkeleton,
} from "../Skeletons.jsx";
import { btnGhost, btnPrimary, panel } from "../styles.js";
import {
  fetchCoordinatorRth,
  verifyCoordinatorRthQrScan,
} from "../../services/parcelService.js";
import { useNetworkResource } from "../../hooks/useNetworkResource.js";
import { formatDate } from "../../utils/format.js";
import Icon from "../Icon.jsx";

const PAGE_SIZE = 10;
const EMPTY_RTH = { pending: [], confirmed: [], counts: { pending: 0, confirmed: 0, total: 0 } };

function getPendingParcelLabel(p) {
  if (p?.display_label) return p.display_label;
  const shopOrSeller = String(
    p?.shop_name || p?.seller_name || p?.seller || "Seller"
  ).trim() || "Seller";
  return `${shopOrSeller}'s Parcel`;
}

export default function CoordinatorRthSection({ onConfirmed } = {}) {
  const {
    data,
    loading,
    refreshing,
    error,
    offlineEmpty,
    isStaleOffline,
    cachedAt,
    reload: loadRth,
  } = useNetworkResource(
    "coordinator-rth",
    async () => {
      const res = await fetchCoordinatorRth();
      if (res?.success) {
        return {
          pending: res.pending || [],
          confirmed: res.confirmed || [],
          counts: res.counts || {
            pending: res.pending?.length || 0,
            confirmed: res.confirmed?.length || 0,
            total: (res.pending?.length || 0) + (res.confirmed?.length || 0),
          },
        };
      }
      return EMPTY_RTH;
    },
    { initialData: EMPTY_RTH }
  );
  const [tab, setTab] = useState("pending"); // "pending" | "confirmed"
  const [page, setPage] = useState(1);
  const [selectedContext, setSelectedContext] = useState(null); // { parcel, scanProofToken, scannedAt }
  const [scannerOpen, setScannerOpen] = useState(false);
  const [verifyingScan, setVerifyingScan] = useState(false);
  const [scanError, setScanError] = useState("");

  const list = tab === "pending" ? data.pending : data.confirmed;
  useEffect(() => setPage(1), [tab]);
  const visible = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const openScanner = () => {
    setScanError("");
    setScannerOpen(true);
  };

  const handlePhysicalQrScan = async (rawCode) => {
    if (verifyingScan) return;
    const code = String(rawCode || "").trim();
    if (!code) return;
    setVerifyingScan(true);
    setScanError("");
    try {
      const res = await verifyCoordinatorRthQrScan(code);
      if (res?.success && res?.scan_proof_token && res?.parcel) {
        setScannerOpen(false);
        setSelectedContext({
          parcel: res.parcel,
          scanProofToken: res.scan_proof_token,
          scannedAt: res.scanned_at,
        });
      } else {
        setScanError(
          res?.message ||
            "Scanned QR code does not match any Pending Arrival Return to Hub parcel."
        );
      }
    } catch (err) {
      setScanError(
        err?.message ||
          "Scanned QR code is invalid or not eligible for Return to Hub arrival confirmation."
      );
    } finally {
      setVerifyingScan(false);
    }
  };

  return (
    <section className={`${panel} mb-7 flex flex-col p-6 max-[820px]:mb-0 max-[820px]:min-h-[calc(100dvh-132px-env(safe-area-inset-bottom))] max-[600px]:p-4`}>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e7eb] pb-4 dark:border-night-line">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[19px] font-bold text-[#1e293b] dark:text-white">
              <Icon name="undo-2" className="mr-2 text-[#dc2626] dark:text-[#ff7b7b]" />
              Return to Hub (RTH) Physical Verification
            </h2>
          </div>
          <p className="mt-1 text-[13px] text-[#64748b] dark:text-[#9c948c]">
            Monitor rider returns in transit and scan the parcel&apos;s physical QR code at the hub to confirm arrival.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openScanner}
            className={btnPrimary}
            title="Scan the physical QR code attached to a returned parcel"
          >
            <Icon name="qr-code" className="mr-1.5" /> Scan Parcel QR
          </button>
          <button
            type="button"
            onClick={loadRth}
            className={`${btnGhost} h-9 w-9 !p-0`}
            title="Refresh list"
            aria-label="Refresh list"
          >
            <Icon name="refresh-cw" className={`${loading || refreshing ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {isStaleOffline && <CachedDataNotice updatedAt={cachedAt} />}

      {/* Tabs: Pending vs Confirmed */}
      <div className="mb-4 grid grid-cols-2 items-stretch gap-2.5 sm:inline-flex sm:items-center sm:gap-3">
        <button
          type="button"
          onClick={() => setTab("pending")}
          className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-center text-[12.5px] sm:px-4 sm:py-2 sm:text-[13px] font-bold leading-snug transition ${
            tab === "pending"
              ? "border-[#fde047] bg-[#fef9c3] text-[#a16207] dark:border-yellow-500/40 dark:bg-yellow-500/15 dark:text-[#facc15]"
              : "border-slate-200/80 bg-slate-50/70 text-[#64748b] hover:bg-[#f1f5f9] dark:border-night-line dark:bg-night-head/60 dark:text-[#9c948c] dark:hover:bg-night-line"
          }`}
        >
          <Icon name="clock" className="shrink-0" />
          <span className="min-w-0">Pending Arrival</span>
          <span className="shrink-0 rounded-full bg-white/90 px-2 py-0.5 text-xs font-extrabold text-[#a16207] dark:bg-night-panel dark:text-[#facc15]">
            {data.counts.pending}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setTab("confirmed")}
          className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-center text-[12.5px] sm:px-4 sm:py-2 sm:text-[13px] font-bold leading-snug transition ${
            tab === "confirmed"
              ? "border-[#bbf7d0] bg-[#dcfce7] text-[#15803d] dark:border-green-500/40 dark:bg-green-500/15 dark:text-[#4ade80]"
              : "border-slate-200/80 bg-slate-50/70 text-[#64748b] hover:bg-[#f1f5f9] dark:border-night-line dark:bg-night-head/60 dark:text-[#9c948c] dark:hover:bg-night-line"
          }`}
        >
          <Icon name="circle-check" className="shrink-0" />
          <span className="min-w-0">Confirmed at Hub</span>
          <span className="shrink-0 rounded-full bg-white/90 px-2 py-0.5 text-xs font-extrabold text-[#15803d] dark:bg-night-panel dark:text-[#4ade80]">
            {data.counts.confirmed}
          </span>
        </button>
      </div>

      {/* Content Table / Cards */}
      {loading ? (
        <>
          <div className="hidden min-[701px]:block overflow-x-auto rounded-xl border border-[#e5e7eb] dark:border-night-line">
            <table className="w-full min-w-[700px] border-collapse text-left text-[13px]">
              <thead className="bg-[#f8fafc] text-xs font-semibold uppercase tracking-wider text-[#64748b] dark:bg-night-head dark:text-[#9c948c]">
                <tr>
                  <th className="px-4 py-3">{tab === "pending" ? "Parcel" : "Transaction Number"}</th>
                  <th className="px-4 py-3">Assigned Rider</th>
                  <th className="px-4 py-3">Seller</th>
                  <th className="px-4 py-3">Return Reason</th>
                  <th className="px-4 py-3">{tab === "pending" ? "Marked For Return" : "Confirmed Date"}</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">{tab === "pending" ? "Verification" : "Action"}</th>
                </tr>
              </thead>
              <TableSkeleton rows={4} cols={7} />
            </table>
          </div>
          <div className="min-[701px]:hidden">
            <ParcelCardListSkeleton count={3} label="Loading Return to Hub parcels" />
          </div>
        </>
      ) : offlineEmpty ? (
        <OfflineState compact title="Return to Hub queue unavailable offline" text="Reconnect to the internet to check returned parcels awaiting arrival." onRetry={loadRth} />
      ) : error && list.length === 0 ? (
        <LoadErrorState compact title="Unable to load Return to Hub parcels" message={error} onRetry={loadRth} />
      ) : list.length === 0 ? (
        <div className="py-8">
          <EmptyState
            icon="undo-2"
            title={tab === "pending" ? "No pending returns awaiting arrival" : "No confirmed returns yet"}
            text={
              tab === "pending"
                ? "Parcels marked for Return to Hub by riders will appear here until their physical QR code is scanned at the hub."
                : "Confirmed returns will be preserved here with complete custody history."
            }
          />
        </div>
      ) : (
        <>
          {/* Desktop & Tablet Table View (min-[701px]) */}
          <div className="hidden min-[701px]:block overflow-x-auto rounded-xl border border-[#e5e7eb] dark:border-night-line">
            <table className="w-full min-w-[700px] border-collapse text-left text-[13px]">
              <thead className="bg-[#f8fafc] text-xs font-semibold uppercase tracking-wider text-[#64748b] dark:bg-night-head dark:text-[#9c948c]">
                <tr>
                  <th className="px-4 py-3">{tab === "pending" ? "Parcel" : "Transaction Number"}</th>
                  <th className="px-4 py-3">Assigned Rider</th>
                  <th className="px-4 py-3">Seller</th>
                  <th className="px-4 py-3">Return Reason</th>
                  <th className="px-4 py-3">{tab === "pending" ? "Marked For Return" : "Confirmed Date"}</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">{tab === "pending" ? "Verification" : "Action"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e5e7eb] text-[#334155] dark:divide-night-line dark:text-[#d1c9c2]">
                {visible.map((p) => {
                  const key = p.parcel_id || p.transaction_number;
                  return (
                    <tr key={key} className="hover:bg-[#f8fafc] dark:hover:bg-night-head/50">
                      <td
                        className={`px-4 py-3.5 font-bold text-[#1e293b] dark:text-white ${
                          tab === "confirmed" ? "font-mono" : ""
                        }`}
                      >
                        {tab === "pending"
                          ? getPendingParcelLabel(p)
                          : p.transaction_number || p.parcel_id}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="font-medium text-[#1e293b] dark:text-white">
                          {p.assigned_rider_name || p.rider_name || "Rider"}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <span>{p.shop_name || p.seller_name || p.seller || "Seller"}</span>
                      </td>
                      <td className="px-4 py-3.5 max-w-[200px] truncate" title={p.rth_reason || p.return_note}>
                        <span className="font-semibold text-rose-700 dark:text-rose-400">
                          {p.rth_reason || p.return_note || "Buyer Refused / Cancelled"}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#64748b] dark:text-[#9c948c]">
                        {tab === "pending"
                          ? formatDate(p.rth_requested_at || p.updated_at)
                          : formatDate(p.rth_confirmed_at || p.updated_at)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge
                          status={
                            tab === "pending"
                              ? "Return to Hub"
                              : "Return to Hub – Confirmed"
                          }
                        />
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        {tab === "pending" ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11.5px] font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                            <Icon name="qr-code" className="h-3.5 w-3.5" />
                            Awaiting QR Scan
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setSelectedContext({ parcel: p, scanProofToken: "", scannedAt: "" })}
                            className={`${btnGhost} !px-3 !py-1 text-xs`}
                          >
                            View Record
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View (max-[700px]) */}
          <div className="min-[701px]:hidden flex-1 space-y-3">
            {visible.map((p) => {
              const key = p.parcel_id || p.transaction_number;
              const dateVal =
                tab === "pending"
                  ? formatDate(p.rth_requested_at || p.updated_at)
                  : formatDate(p.rth_confirmed_at || p.updated_at);
              return (
                <article
                  key={key}
                  className="rounded-xl border border-[#e5e7eb] bg-[#fcfcfd] p-3.5 shadow-2xs dark:border-night-line dark:bg-night-head"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="block text-[11px] font-semibold uppercase tracking-wide text-[#94a3b8]">
                        {tab === "pending" ? "Parcel" : "Transaction No."}
                      </span>
                      <strong
                        className={`block truncate text-[14px] font-bold text-[#1e293b] dark:text-white ${
                          tab === "confirmed" ? "font-mono" : ""
                        }`}
                      >
                        {tab === "pending"
                          ? getPendingParcelLabel(p)
                          : p.transaction_number || p.parcel_id}
                      </strong>
                    </div>
                    <StatusBadge
                      status={
                        tab === "pending"
                          ? "Return to Hub"
                          : "Return to Hub – Confirmed"
                      }
                    />
                  </div>

                  <p className="mt-2.5 flex items-start gap-2 rounded-lg bg-rose-50/80 px-2.5 py-2 text-[12.5px] font-semibold text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
                    <Icon name="circle-alert" className="mt-0.5 shrink-0 text-[13px]" />
                    <span className="min-w-0 break-words">
                      {p.rth_reason || p.return_note || "Buyer Refused / Cancelled"}
                    </span>
                  </p>

                  <div className="mt-2.5 grid grid-cols-2 gap-2 text-[12.5px] text-[#475569] dark:text-[#d1c9c2]">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Icon name="bike" className="shrink-0 text-[#94a3b8]" />
                      <span className="truncate font-medium text-[#1e293b] dark:text-white">
                        {p.assigned_rider_name || p.rider_name || "Rider"}
                      </span>
                    </div>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Icon name="store" className="shrink-0 text-[#94a3b8]" />
                      <span className="truncate">
                        {p.shop_name || p.seller_name || p.seller || "Seller"}
                      </span>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#edf0f4] pt-2.5 dark:border-night-line">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] text-[#64748b] dark:text-[#9c948c]">
                      <Icon name="clock" className="shrink-0" />
                      <span className="truncate">{dateVal}</span>
                    </span>
                    {tab === "pending" ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
                        <Icon name="qr-code" className="h-3 w-3" />
                        <span>Awaiting QR Scan</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedContext({ parcel: p, scanProofToken: "", scannedAt: "" })}
                        className={`${btnGhost} shrink-0 !px-3 !py-1.5 text-xs`}
                      >
                        <span>View Record</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      {!loading && !offlineEmpty && !(error && list.length === 0) && (
        <div className="mt-auto pt-3">
          <Pagination page={page} pageSize={PAGE_SIZE} total={list.length} onPage={setPage} />
        </div>
      )}

      {/* Camera-Only Physical QR Scanner Modal (NO manual entry allowed) */}
      <Modal
        open={scannerOpen}
        onClose={() => {
          if (!verifyingScan) {
            setScannerOpen(false);
            setScanError("");
          }
        }}
        z="z-[3400]"
        className="max-h-[90vh] w-full max-w-[480px] overflow-y-auto p-6 dark:bg-night-panel"
      >
        <div className="flex items-center justify-between border-b border-[#eee] pb-3.5 dark:border-night-line">
          <div>
            <h3 className="text-[17px] font-bold text-[#1e293b] dark:text-white">
              Scan Physical Parcel QR
            </h3>
            <p className="text-[12px] text-[#64748b] dark:text-[#9c948c]">
              Point your camera at the QR code attached to the returned parcel at the hub.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setScannerOpen(false);
              setScanError("");
            }}
            aria-label="Close scanner"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#f4f6f8] text-[#7c8da0] hover:text-[#1e293b] dark:bg-night-line dark:hover:text-white"
          >
            <Icon name="x" className="text-sm" />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          {scannerOpen && (
            <QrScanner
              autoStart
              btnClass="bg-brand hover:bg-brand-dark"
              onScan={handlePhysicalQrScan}
            />
          )}

          {verifyingScan && (
            <div className="flex items-center justify-center gap-2 rounded-xl border border-brand/25 bg-brand-soft/60 px-3 py-2.5 text-[12.5px] font-semibold text-brand dark:bg-brand/15">
              <Icon name="refresh-cw" className="h-4 w-4 animate-spin" />
              <span>Validating scanned parcel QR…</span>
            </div>
          )}

          {scanError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-[12.5px] font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
              <Icon name="circle-alert" className="mr-1.5 inline" />
              {scanError}
            </div>
          )}

          <p className="text-center text-[11.5px] text-[#64748b] dark:text-[#9c948c]">
            Manual transaction number entry is disabled for Return to Hub physical arrival verification.
          </p>
        </div>
      </Modal>

      {/* Coordinator RTH Physical Confirmation / Record Modal */}
      {selectedContext?.parcel && (
        <CoordinatorRthModal
          parcel={selectedContext.parcel}
          scanProofToken={selectedContext.scanProofToken}
          scannedAt={selectedContext.scannedAt}
          open={!!selectedContext?.parcel}
          onClose={() => setSelectedContext(null)}
          onConfirmed={() => {
            loadRth();
            onConfirmed?.();
          }}
        />
      )}
    </section>
  );
}
