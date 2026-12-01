import { useState } from "react";
import { Link } from "react-router-dom";
import StatusBadge from "../StatusBadge.jsx";
import { DetailList, Notice } from "../portal.jsx";
import { btnGhost, btnPrimary, panel } from "../styles.js";
import { getParcelAddress } from "../../store/customers.js";
import Icon from "../Icon.jsx";

// Ipinapakita pagkatapos matagumpay na ma-register ang parcel.
// Lahat ng laman ay galing sa sagot ng backend (+ saved address).
export default function ParcelCreated({ parcel, onReset }) {
  const [copied, setCopied] = useState(false);
  const address = getParcelAddress(parcel);

  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(parcel.parcel_id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* hindi pinayagan ng browser ang clipboard */
    }
  };

  const categoryDisplay = parcel.content_category
    ? parcel.content_category === "Other" && parcel.other_category_description
      ? `Other (${parcel.other_category_description})`
      : parcel.content_category
    : "Unspecified";

  const isDiscreetParcel = Boolean(parcel.discrete_item) || parcel.content_category === "Discreet";

  const discreetDisplay = isDiscreetParcel
    ? "Yes — Exclusive Discreet Shop"
    : "No (Standard Handling)";

  return (
    <section className={`${panel} mx-auto max-w-4xl space-y-6 p-6 sm:p-7 max-[600px]:p-4`}>
      <Notice tone="success" icon="circle-check" role="status">
        <strong>Parcel registered successfully.</strong>{" "}
        {isDiscreetParcel
          ? "Next step: upload a video showing ONLY the external packaging and sealing process (do not expose the actual product)."
          : "Next step: upload the packing video proof so the Coordinator can verify your parcel and declaration."}
      </Notice>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[12px] font-semibold uppercase tracking-[.3px] text-[#999]">Parcel ID</p>
          <p className="font-mono text-[20px] font-bold" title={parcel.parcel_id}>
            {parcel.parcel_id && parcel.parcel_id.length > 10
              ? `${parcel.parcel_id.slice(0, 2)}-${parcel.parcel_id.slice(-6)}`
              : parcel.parcel_id}
          </p>
        </div>
        <StatusBadge status={parcel.status} />
      </div>

      <DetailList
        rows={[
          ["Transaction number", parcel.transaction_number],
          ["Receiver", parcel.receiver_name],
          ["Address", address],
          ["Contact", parcel.receiver_contact],
          ["Shop category", categoryDisplay],
          [isDiscreetParcel ? "General item description" : "Item description", parcel.contents],
          ["Discreet privacy mode", discreetDisplay],
        ]}
      />

      {isDiscreetParcel && (
        <div className="rounded-xl border border-purple-200 bg-purple-50 p-3.5 text-[12.5px] leading-relaxed text-purple-900 dark:border-purple-500/30 dark:bg-purple-950/30 dark:text-purple-200">
          <Icon name="shield-check" className="mr-2 text-purple-600 dark:text-purple-300" />
          <strong>Discreet Parcel Video Proof Rule:</strong> Record <strong>only the external packaging and sealing process</strong>. Do <strong>not</strong> expose the actual product in the submitted video. Coordinators verify packaging and sealing evidence without requiring product disclosure.
        </div>
      )}

      <p className="rounded-xl bg-[#fafafa] p-3.5 text-[13px] text-[#777] dark:bg-night-head dark:text-[#d1c9c2]">
        <Icon name="qr-code" className="mr-2 text-brand" />
        Use the Shopee QR already on the parcel. SPX Express / LogiSync uses the parcel&apos;s existing transaction QR.
      </p>

      <div className="flex flex-wrap gap-3">
        <Link to={`/seller/scan?txn=${encodeURIComponent(parcel.transaction_number)}&upload=1`} className={btnPrimary}>
          <Icon name="video" /> Upload video now
        </Link>
        <button type="button" onClick={copyId} className={btnGhost}>
          <Icon name="copy" /> {copied ? "Copied!" : "Copy parcel ID"}
        </button>
        <button type="button" onClick={onReset} className={btnGhost}>Register another parcel</button>
      </div>
    </section>
  );
}
