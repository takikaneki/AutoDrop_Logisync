import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ShipmentDetailsView from "../components/parcels/ShipmentDetailsView.jsx";
import { EmptyState } from "../components/ui.jsx";
import { LoadErrorState, OfflineState, ShipmentDetailSkeleton } from "../components/Skeletons.jsx";
import { isOnline, useReconnectRefresh } from "../utils/network.js";
import { btnGhost, inputCls, panel } from "../components/styles.js";
import {
  archiveParcel,
  decideDiscreetHandling,
  getByTransaction,
  getCoordinatorParcel,
  restoreParcel,
} from "../services/parcelService.js";
import { getUser } from "../api.js";
import { logAction } from "../store/audit.js";
import { toast } from "../store/toast.js";
import Icon from "../components/Icon.jsx";

const dateValue = (v) => {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
};

export default function ParcelDetails() {
  const { id = "" } = useParams();
  const [parcel, setParcel] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [discreetRemarks, setDiscreetRemarks] = useState("");
  const [discreetBusy, setDiscreetBusy] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);
  const user = getUser();
  const isCoordinator = user?.role === "coordinator";

  const load = async () => {
    if (!isOnline()) {
      setLoading(false);
      setError("");
      return;
    }
    setLoading(true);
    setError("");
    try {
      let result;
      try {
        result = await getCoordinatorParcel(decodeURIComponent(id));
      } catch {
        result = await getByTransaction(decodeURIComponent(id));
      }
      const record = result?.parcel || result;
      if (!record || !(record.parcel_id || record.id || record.transaction_number)) {
        throw new Error("The server did not return parcel details.");
      }
      setParcel({
        ...record,
        _videos: result?.videos || [],
        _verificationRecords: result?.verification_records || [],
        _declarationHistory: result?.declaration_history || [],
      });
      setDiscreetRemarks(record.discreet_review_remarks || "");
    } catch (e) {
      setError(e.message || "Unable to load parcel details.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useReconnectRefresh(load);

  const handleDiscreetDecision = async (decision) => {
    if (!parcel?.parcel_id) return;
    if (decision === "REJECT" && !discreetRemarks.trim()) {
      toast("Please provide a short note explaining why the discreet request is rejected.", "error");
      return;
    }
    setDiscreetBusy(true);
    try {
      await decideDiscreetHandling(parcel.parcel_id, decision, discreetRemarks.trim());
      logAction({
        category: "Discreet Verification",
        action: decision === "APPROVE" ? "Approved discreet handling" : "Rejected discreet handling",
        target: parcel.parcel_id,
        detail: discreetRemarks.trim(),
      });
      toast(
        decision === "APPROVE"
          ? `Discreet handling approved for ${parcel.parcel_id}`
          : `Discreet handling rejected for ${parcel.parcel_id}`
      );
      await load();
    } catch (e) {
      toast(e.message, "error");
    } finally {
      setDiscreetBusy(false);
    }
  };

  if (loading && isOnline()) {
    return <ShipmentDetailSkeleton />;
  }

  if (!parcel && !isOnline()) {
    return (
      <section className="mx-auto max-w-5xl">
        <OfflineState
          title="Shipment details unavailable offline"
          text="Reconnect to the internet to load full shipment details."
          onRetry={load}
        />
        <div className="mt-4 text-center">
          <Link to="/parcels" className={btnGhost}>
            Back to Parcel Records
          </Link>
        </div>
      </section>
    );
  }

  if (error || !parcel) {
    return (
      <section className="mx-auto max-w-5xl">
        <LoadErrorState
          title="Shipment details unavailable"
          message={error || "Parcel not found."}
          onRetry={load}
        />
        <div className="mt-4 text-center">
          <Link to="/parcels" className={btnGhost}>
            Back to Parcel Records
          </Link>
        </div>
      </section>
    );
  }

  const isCompletedForArchive = Boolean(
    parcel &&
      String(parcel.status || "").toUpperCase() !== "REJECTED" &&
      String(parcel.verification_status || "").toUpperCase() !== "REJECTED" &&
      ((String(parcel.status || "").toUpperCase() === "DELIVERED" && !parcel.return_to_hub) ||
        (String(parcel.status || "").toUpperCase() === "RTH_CONFIRMED" &&
          (String(parcel.rth_status || "").toUpperCase() === "CONFIRMED" || Boolean(parcel.rth_confirmed_at))))
  );

  const handleToggleArchive = async () => {
    if (!parcel?.parcel_id) return;
    setArchiveBusy(true);
    try {
      if (parcel.is_archived) {
        await restoreParcel(parcel.parcel_id);
        toast(`Parcel ${parcel.parcel_id} restored to active records.`);
      } else {
        await archiveParcel(parcel.parcel_id);
        toast(`Parcel ${parcel.parcel_id} archived.`);
      }
      await load();
    } catch (e) {
      toast(e?.message || "Failed to update archive status.", "error");
    } finally {
      setArchiveBusy(false);
    }
  };

  const archiveCard =
    isCoordinator && (parcel.is_archived || isCompletedForArchive) ? (
      <section className={`${panel} flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5`}>
        <div className="flex items-start gap-3">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
              parcel.is_archived
                ? "bg-slate-200 text-slate-700 dark:bg-night-head dark:text-[#d1c9c2]"
                : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
            }`}
          >
            <Icon name="archive" />
          </span>
          <div>
            <h3 className="text-[14px] font-bold text-[#1e293b] dark:text-white">
              {parcel.is_archived ? "Archived Completed Record" : "Archive Completed Parcel"}
            </h3>
            <p className="mt-0.5 text-[12px] text-[#64748b] dark:text-[#b8b0a8]">
              {parcel.is_archived
                ? `Archived${parcel.archived_by_name ? ` by ${parcel.archived_by_name}` : ""}${parcel.archived_at ? ` on ${dateValue(parcel.archived_at)}` : ""}. All parcel details, videos, and history remain intact.`
                : "Move this completed parcel out of active monitoring without deleting any parcel records, videos, or history."}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={archiveBusy}
          onClick={handleToggleArchive}
          className={
            parcel.is_archived
              ? "inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-[12.5px] font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
              : "inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-[12.5px] font-bold text-slate-700 transition hover:border-brand hover:text-brand disabled:opacity-50 dark:border-night-line dark:bg-night-head dark:text-[#f1eeeb]"
          }
        >
          <Icon name={parcel.is_archived ? "rotate-ccw" : "archive"} />
          <span>
            {archiveBusy
              ? "Saving..."
              : parcel.is_archived
                ? "Restore to Active"
                : "Archive Parcel"}
          </span>
        </button>
      </section>
    ) : null;

  const coordinatorSlot = archiveCard;

  return (
    <ShipmentDetailsView
      parcel={parcel}
      videos={parcel._videos || []}
      verificationRecords={parcel._verificationRecords || []}
      backTo="/parcels"
      backLabel="Back to Parcel Records"
      coordinatorSlot={coordinatorSlot}
    />
  );
}
