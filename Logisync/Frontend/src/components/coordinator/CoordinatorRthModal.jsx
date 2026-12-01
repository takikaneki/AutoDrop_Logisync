import { useState } from "react";
import { Modal } from "../ui.jsx";
import StatusBadge from "../StatusBadge.jsx";
import { btnGhost, btnPrimary, inputCls, labelCls, textareaCls } from "../styles.js";
import { confirmCoordinatorRth } from "../../services/parcelService.js";
import { formatDate } from "../../utils/format.js";
import { toast } from "../../store/toast.js";
import Icon from "../Icon.jsx";

export default function CoordinatorRthModal({
  parcel,
  open,
  onClose,
  onConfirmed,
  scanProofToken = "",
  scannedAt = "",
}) {
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!parcel) return null;

  const isConfirmed =
    parcel.rth_status === "CONFIRMED" ||
    parcel.status === "RTH_CONFIRMED" ||
    parcel.status === "Return to Hub – Confirmed";
  const hasValidScanProof = Boolean(String(scanProofToken || "").trim());

  const shopOrSeller = String(
    parcel.shop_name || parcel.seller_name || parcel.seller || "Seller"
  ).trim() || "Seller";
  const displayLabel = parcel.display_label || `${shopOrSeller}'s Parcel`;
  const txn = parcel.transaction_number || parcel.parcel_id || "—";
  const parcelId = parcel.parcel_id || parcel.transaction_number;

  const riderName =
    parcel.assigned_rider_name ||
    parcel.rider_name ||
    parcel.rider ||
    "Rider";
  const sellerName = parcel.seller_name || parcel.seller || "Seller";
  const returnReason =
    parcel.rth_reason ||
    parcel.return_note ||
    parcel.lastFailure ||
    "Buyer Cancelled / Refused Delivery";
  const requestedAt = parcel.rth_requested_at || parcel.updated_at;
  const confirmedAt = parcel.rth_confirmed_at;
  const confirmedByName = parcel.rth_confirmed_by_name;
  const confirmedNotes = parcel.rth_confirmed_notes;
  const proofPhoto = parcel.delivery_proof || parcel.proof || "";

  const handleConfirm = async () => {
    if (isConfirmed) {
      toast("This parcel has already been confirmed at the Hub.", "info");
      return;
    }
    if (!hasValidScanProof) {
      setError(
        "Physical QR code scan via camera is required before confirming arrival at the hub."
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await confirmCoordinatorRth(parcelId, {
        notes: notes.trim(),
        scan_proof_token: scanProofToken,
        scan_source: "camera_qr",
      });
      if (res?.success) {
        toast(`Parcel ${txn} physical arrival confirmed at the Hub.`, "success");
        if (onConfirmed)
          onConfirmed(
            res.parcel || {
              ...parcel,
              rth_status: "CONFIRMED",
              status: "RTH_CONFIRMED",
            }
          );
        onClose();
      } else {
        setError(res?.message || "Failed to confirm return to hub.");
      }
    } catch (err) {
      setError(err.message || "Failed to confirm return to hub.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      z="z-[3500]"
      className="max-h-[90vh] w-full max-w-[500px] overflow-y-auto p-6 dark:bg-night-panel"
    >
      <div className="flex items-center justify-between border-b border-[#eee] pb-3.5 dark:border-night-line">
        <div>
          <h3 className="text-[18px] font-bold text-[#1e293b] dark:text-white">
            Return to Hub Physical Verification
          </h3>
          <p className="text-[12px] text-[#64748b] dark:text-[#9c948c]">
            Coordinator custody confirmation for returned parcel
          </p>
        </div>
        <button
          onClick={onClose}
          aria-label="Close"
          className="flex h-8 w-8 items-center justify-center rounded-full bg-[#f4f6f8] text-[#7c8da0] hover:text-[#1e293b] dark:bg-night-line dark:hover:text-white"
        >
          <Icon name="x" className="text-sm" />
        </button>
      </div>

      <div className="mt-4 space-y-4">
        {/* Top Status & Identifier */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f8fafc] p-3.5 dark:bg-night-soft">
          <div>
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#64748b] dark:text-[#9c948c]">
              {isConfirmed || hasValidScanProof ? "Transaction Number" : "Parcel"}
            </span>
            <span
              className={
                isConfirmed || hasValidScanProof
                  ? "font-mono text-[16px] font-bold text-[#1e293b] dark:text-white"
                  : "text-[16px] font-bold text-[#1e293b] dark:text-white"
              }
            >
              {isConfirmed || hasValidScanProof ? txn : displayLabel}
            </span>
          </div>
          <div>
            <StatusBadge
              status={
                isConfirmed
                  ? "Return to Hub – Confirmed"
                  : "Return to Hub"
              }
            />
          </div>
        </div>

        {/* Physical QR Scan Verified Banner */}
        {!isConfirmed && hasValidScanProof && (
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[12.5px] text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-300">
            <Icon name="qr-code" className="mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div>
              <strong className="font-bold">Physical QR Scan Verified</strong>
              <p className="mt-0.5 text-[12px] opacity-90">
                Parcel QR matched at the hub
                {scannedAt ? ` on ${formatDate(scannedAt)}` : ""}. You may now confirm physical arrival.
              </p>
            </div>
          </div>
        )}

        {/* Parcel Details */}
        <div className="space-y-2 rounded-xl border border-[#e5e7eb] p-3.5 text-[13px] dark:border-night-line">
          <div className="grid grid-cols-[130px_1fr] gap-2">
            <span className="text-[#64748b] dark:text-[#9c948c]">Assigned Rider:</span>
            <span className="font-semibold text-[#1e293b] dark:text-white">{riderName}</span>

            <span className="text-[#64748b] dark:text-[#9c948c]">Seller:</span>
            <span className="font-semibold text-[#1e293b] dark:text-white">{sellerName}</span>

            <span className="text-[#64748b] dark:text-[#9c948c]">Receiver:</span>
            <span className="text-[#1e293b] dark:text-white">{parcel.receiver_name || parcel.receiver || "—"}</span>

            <span className="text-[#64748b] dark:text-[#9c948c]">Contents:</span>
            <span className="text-[#1e293b] dark:text-white">{parcel.contents || "—"}</span>

            <span className="text-[#64748b] dark:text-[#9c948c]">Return Reason:</span>
            <span className="font-semibold text-[#b91c1c] dark:text-[#f87171]">{returnReason}</span>

            <span className="text-[#64748b] dark:text-[#9c948c]">RTH Requested:</span>
            <span className="text-[#1e293b] dark:text-white">
              {requestedAt ? formatDate(requestedAt) : "—"}
            </span>

            {isConfirmed && confirmedAt && (
              <>
                <span className="text-[#64748b] dark:text-[#9c948c]">Hub Confirmed:</span>
                <span className="font-bold text-[#7c3aed] dark:text-[#c4b5fd]">
                  {formatDate(confirmedAt)}
                </span>
              </>
            )}

            {isConfirmed && confirmedByName && (
              <>
                <span className="text-[#64748b] dark:text-[#9c948c]">Confirmed By:</span>
                <span className="font-semibold text-[#1e293b] dark:text-white">
                  {confirmedByName}
                </span>
              </>
            )}

            {isConfirmed && confirmedNotes && (
              <>
                <span className="text-[#64748b] dark:text-[#9c948c]">Hub Notes:</span>
                <span className="italic text-[#1e293b] dark:text-white">"{confirmedNotes}"</span>
              </>
            )}
          </div>
        </div>

        {/* Rider RTH Proof Photo (if uploaded by Rider) */}
        {proofPhoto && (
          <div className="rounded-xl border border-[#e5e7eb] bg-[#f8fafc] p-3.5 dark:border-night-line dark:bg-night-soft">
            <span className="mb-2 block text-[12px] font-bold text-[#1e293b] dark:text-white">
              <Icon name="image" className="mr-1.5 text-brand" />
              Rider Submitted RTH Proof Photo
            </span>
            <img
              src={proofPhoto}
              alt="Rider Return to Hub proof"
              className="max-h-[220px] w-full rounded-lg border border-[#e5e7eb] bg-white object-contain dark:border-night-line"
            />
          </div>
        )}

        {/* Confirmation status message */}
        {isConfirmed ? (
          <div className="rounded-xl border border-[#c4b5fd] bg-[#f5f3ff] p-3 text-[13px] text-[#6d28d9] dark:border-[#5b21b6] dark:bg-[#241b35] dark:text-[#c4b5fd]">
            <Icon name="circle-check" className="mr-2 font-bold" />
            <strong>Physical Return Confirmed:</strong> This parcel has been safely received and confirmed at the Hub. No further action is required.
          </div>
        ) : !hasValidScanProof ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] text-amber-800 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-200">
            <Icon name="qr-code" className="mr-2 font-bold" />
            <strong>Physical QR Scan Required:</strong> Scan the actual QR code attached to this returned parcel using the camera QR scanner to confirm its physical arrival at the hub.
          </div>
        ) : (
          <div>
            <label className={labelCls} htmlFor="hubNotes">
              Coordinator Hub Notes (Optional or for condition remarks)
            </label>
            <textarea
              id="hubNotes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={textareaCls}
              placeholder="e.g. Package received intact at Bay 3; no seal tampering."
            />
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
            <Icon name="circle-alert" className="mr-1.5" />
            {error}
          </div>
        )}
      </div>

      <div className="mt-6 flex items-center justify-end gap-2.5">
        <button type="button" onClick={onClose} className={btnGhost}>
          Close
        </button>
        {!isConfirmed && hasValidScanProof && (
          <button
            type="button"
            onClick={handleConfirm}
            disabled={busy}
            className={`${btnPrimary} !bg-[#7c3aed] hover:!bg-[#6d28d9]`}
          >
            <Icon name="undo-2" className="mr-1.5" />
            {busy ? "Confirming…" : "Confirm Physical Arrival at Hub"}
          </button>
        )}
      </div>
    </Modal>
  );
}
