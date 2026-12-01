import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Topbar from "../components/Topbar.jsx";
import ScanPanel from "../components/qr/ScanPanel.jsx";
import PortalRecentScans from "../components/qr/PortalRecentScans.jsx";
import CoordinatorRthModal from "../components/coordinator/CoordinatorRthModal.jsx";
import { panel } from "../components/styles.js";
import { findParcel, verifyCoordinatorRthQrScan } from "../services/parcelService.js";
import { logPortalScan, usePortalScans } from "../store/portalScans.js";

export default function CoordinatorScan() {
  const navigate = useNavigate();
  const scans = usePortalScans("coordinator");
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState("");
  const [rthScanContext, setRthScanContext] = useState(null);

  const handleLookup = async (value, source = "manual") => {
    const code = String(value || "").trim();
    if (!code) return;
    setLooking(true);
    setError("");
    try {
      const res = await findParcel(code, "coordinator");
      const p = res?.parcel || res;
      if (!p) {
        setError("Parcel not found.");
        return;
      }
      logPortalScan("coordinator", p, code);
      const rthStatus = String(p.rth_status || "").toUpperCase();
      const status = String(p.status || "").toUpperCase();
      const isPendingRth =
        rthStatus === "PENDING" ||
        rthStatus === "PENDING_CONFIRMATION" ||
        status === "RTH_PENDING" ||
        status === "RETURN_TO_HUB";

      if (isPendingRth) {
        if (source !== "camera") {
          setError(
            "Physical QR scan via camera is required to confirm Return to Hub arrival. Manual transaction number entry is not permitted."
          );
          return;
        }
        const scanRes = await verifyCoordinatorRthQrScan(code);
        if (scanRes?.success && scanRes?.scan_proof_token) {
          setRthScanContext({
            parcel: scanRes.parcel || p,
            scanProofToken: scanRes.scan_proof_token,
            scannedAt: scanRes.scanned_at,
          });
          return;
        }
        setError(scanRes?.message || "Failed to validate physical QR scan for Return to Hub.");
        return;
      }
      const txn = p.transaction_number || p.parcel_id || code;
      navigate(`/verification?txn=${encodeURIComponent(txn)}`);
    } catch (err) {
      setError(err?.message || "Could not find parcel.");
    } finally {
      setLooking(false);
    }
  };

  return (
    <>
      <Topbar
        title="Scan QR"
        subtitle="Scan a parcel QR code to verify packing proof or confirm Return to Hub physical arrival."
      />

      <section className={`${panel} p-6 sm:p-7 max-[600px]:p-4`}>
        <ScanPanel
          onValue={handleLookup}
          busy={looking}
          error={error}
          placeholder="Transaction number or parcel ID…"
          btnClass="bg-brand hover:bg-brand-dark"
        />
      </section>

      <PortalRecentScans role="coordinator" scans={scans} />

      {rthScanContext?.parcel && (
        <CoordinatorRthModal
          parcel={rthScanContext.parcel}
          scanProofToken={rthScanContext.scanProofToken}
          scannedAt={rthScanContext.scannedAt}
          open={!!rthScanContext?.parcel}
          onClose={() => setRthScanContext(null)}
          onConfirmed={() => {
            setRthScanContext(null);
            navigate("/parcels");
          }}
        />
      )}
    </>
  );
}
