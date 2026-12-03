import { useEffect, useId, useRef, useState } from "react";

// Live delivery journey scene: SPX Hub → Rider → Customer.
// The rider's position on the road follows the parcel's real status.

const ROAD_PATH =
  "M118 132 C 215 98, 320 128, 262 172 C 215 207, 130 196, 168 238 C 190 262, 262 250, 296 238";

const TONES = {
  idle: { dot: "#94a3b8", text: "#475569", ring: "#94a3b8" },
  transit: { dot: "#ea580c", text: "#c2410c", ring: "#f97316" },
  success: { dot: "#16a34a", text: "#15803d", ring: "#22c55e" },
  warn: { dot: "#d97706", text: "#b45309", ring: "#f59e0b" },
  danger: { dot: "#dc2626", text: "#b91c1c", ring: "#ef4444" },
  purple: { dot: "#7c3aed", text: "#6d28d9", ring: "#8b5cf6" },
};

export function resolveJourneyStage(parcel) {
  const s = String(parcel?.status || "").toUpperCase();
  const del = String(parcel?.delivery_status || "").toUpperCase();
  const verif = String(parcel?.verification_status || "").toUpperCase();
  const rth = String(parcel?.rth_status || "").toUpperCase();

  const rthConfirmed =
    rth === "CONFIRMED" ||
    s === "RTH_CONFIRMED" ||
    (s.includes("RETURN TO HUB") && s.includes("CONFIRMED"));
  const rthPending =
    !rthConfirmed &&
    (rth === "PENDING" ||
      rth === "PENDING_CONFIRMATION" ||
      s === "RTH_PENDING" ||
      s === "RETURN_TO_HUB" ||
      s.includes("RETURN TO HUB") ||
      del === "RETURN_TO_HUB" ||
      Boolean(parcel?.returnToHub || parcel?.return_to_hub));
  const delivered = s === "DELIVERED" || del === "DELIVERED" || Boolean(parcel?.delivered_at);
  const rejected = s === "REJECTED" || verif === "REJECTED";
  const rescheduled = s === "RESCHEDULED" || del === "RESCHEDULED" || Boolean(parcel?.rescheduled);
  const failed = s === "DELIVERY_FAILED" || del === "FAILED";
  const outForDelivery =
    s === "OUT_FOR_DELIVERY" ||
    s === "IN_TRANSIT" ||
    del === "TO_DELIVER" ||
    del === "OUT_FOR_DELIVERY" ||
    del === "IN_TRANSIT" ||
    Boolean(parcel?.scanned_at);
  const verified = s === "VERIFIED" || verif === "VERIFIED";

  if (delivered) return { progress: 1, label: "Delivered to customer", tone: "success", arrived: true };
  if (rthConfirmed) {
    return { progress: 0.04, label: "Returned to SPX Hub", tone: "success", returning: true, hubCheck: true };
  }
  if (rthPending) {
    return {
      progress: 0.24,
      label: "Returning to SPX Hub",
      tone: "danger",
      returning: true,
      moving: true,
      hubCheck: true,
    };
  }
  if (rejected) return { progress: 0, label: "Rejected at hub", tone: "danger" };
  if (failed) return { progress: 0.5, label: "Delivery attempt failed", tone: "danger" };
  if (rescheduled) return { progress: 0.5, label: "Rescheduled delivery", tone: "warn", moving: true };
  if (outForDelivery) return { progress: 0.5, label: "Out for delivery", tone: "transit", moving: true };
  if (verified) return { progress: 0.04, label: "Ready for rider pickup", tone: "transit" };
  if (s === "VIDEO_SUBMITTED") return { progress: 0, label: "Waiting for review at hub", tone: "warn" };
  if (s === "REUPLOAD_REQUESTED") return { progress: 0, label: "Reupload requested", tone: "transit" };
  return { progress: 0, label: "Waiting for video at hub", tone: "idle" };
}

export default function DeliveryJourneyScene({ parcel, compact = false }) {
  const uid = useId().replace(/:/g, "");
  const pathRef = useRef(null);
  const stage = resolveJourneyStage(parcel);
  const tone = TONES[stage.tone] || TONES.idle;
  const [pos, setPos] = useState({ x: 118, y: 132 });

  useEffect(() => {
    const el = pathRef.current;
    if (!el) return;
    const len = el.getTotalLength();

    // When Returning to Hub (pending confirmation), gently animate rider back toward SPX Hub
    if (stage.returning && stage.moving) {
      let frameId;
      const startTime = performance.now();
      const duration = 3400;
      const from = 0.58;
      const to = 0.12;
      const tick = (now) => {
        const t = ((now - startTime) % duration) / duration;
        const p = from - (from - to) * t;
        const pt = el.getPointAtLength(len * p);
        setPos({ x: pt.x, y: pt.y });
        frameId = requestAnimationFrame(tick);
      };
      frameId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(frameId);
    }

    const pt = el.getPointAtLength(len * Math.max(0, Math.min(1, stage.progress)));
    setPos({ x: pt.x, y: pt.y });
  }, [stage.progress, stage.returning, stage.moving]);

  const chipW = Math.round(stage.label.length * 5.7 + 28);
  const flip = stage.returning ? -1 : 1;

  return (
    <div
      className="relative overflow-hidden rounded-xl border border-[#efe4d6] bg-[#faf4ec] shadow-xs dark:border-night-line dark:bg-night-head"
      role="img"
      aria-label={`Delivery journey from SPX Hub to Customer: ${stage.label}`}
    >
      <svg
        viewBox="0 0 400 300"
        className={`block w-full select-none ${compact ? "aspect-[16/9]" : "aspect-[4/3]"}`}
        preserveAspectRatio="xMidYMid slice"
        fontFamily="inherit"
      >
        <defs>
          <linearGradient id={`sky-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#fff8ef" />
            <stop offset="1" stopColor="#f8e8d2" />
          </linearGradient>
          <linearGradient id={`roof-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f97316" />
            <stop offset="1" stopColor="#dc4a1d" />
          </linearGradient>
          <filter id={`shadow-${uid}`} x="-20%" y="-20%" width="140%" height="150%">
            <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#7c4a1e" floodOpacity="0.22" />
          </filter>
          <style>{`
            .dj-dash-${uid}{animation:dj-dash-${uid} 1.2s linear infinite}
            .dj-dash-rev-${uid}{animation:dj-dash-rev-${uid} 1.2s linear infinite}
            .dj-bob-${uid}{animation:dj-bob-${uid} 0.75s ease-in-out infinite}
            .dj-pulse-${uid}{transform-box:fill-box;transform-origin:center;animation:dj-pulse-${uid} 1.8s ease-out infinite}
            .dj-move-${uid}{transition:transform 0.6s cubic-bezier(.4,0,.2,1)}
            @keyframes dj-dash-${uid}{to{stroke-dashoffset:-36}}
            @keyframes dj-dash-rev-${uid}{to{stroke-dashoffset:36}}
            @keyframes dj-bob-${uid}{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}
            @keyframes dj-pulse-${uid}{0%{opacity:.55;transform:scale(.6)}100%{opacity:0;transform:scale(2)}}
            @media (prefers-reduced-motion:reduce){.dj-dash-${uid},.dj-dash-rev-${uid},.dj-bob-${uid},.dj-pulse-${uid}{animation:none}.dj-move-${uid}{transition:none}}
          `}</style>
        </defs>

        {/* Background */}
        <rect width="400" height="300" fill={`url(#sky-${uid})`} />
        <ellipse cx="90" cy="150" rx="120" ry="62" fill="#f3dfc4" opacity="0.55" />
        <ellipse cx="320" cy="250" rx="110" ry="52" fill="#dcebc8" opacity="0.75" />
        <ellipse cx="330" cy="70" rx="80" ry="34" fill="#f3dfc4" opacity="0.4" />

        {/* Road */}
        <path d={ROAD_PATH} fill="none" stroke="#cdc7bd" strokeWidth="30" strokeLinecap="round" strokeLinejoin="round" />
        <path d={ROAD_PATH} fill="none" stroke="#ebe7e0" strokeWidth="24" strokeLinecap="round" strokeLinejoin="round" />
        <path
          ref={pathRef}
          d={ROAD_PATH}
          fill="none"
          stroke="#f08a4b"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeDasharray="10 8"
          className={
            stage.moving
              ? stage.returning
                ? `dj-dash-rev-${uid}`
                : `dj-dash-${uid}`
              : undefined
          }
        />

        {/* Trees */}
        {[
          [28, 214],
          [58, 240],
          [372, 118],
          [352, 150],
          [212, 276],
        ].map(([x, y], i) => (
          <g key={i} transform={`translate(${x} ${y})`}>
            <rect x="-2" y="2" width="4" height="9" rx="1.5" fill="#8a5a36" />
            <circle cx="0" cy="-3" r="10" fill="#6fb36a" />
            <circle cx="-5" cy="1" r="7" fill="#5aa05a" />
            <circle cx="6" cy="0" r="6.5" fill="#7cc075" />
          </g>
        ))}

        {/* SPX Hub */}
        <g filter={`url(#shadow-${uid})`}>
          <rect x="34" y="78" width="112" height="56" rx="4" fill="#3b4a63" />
          <polygon points="26,82 90,44 154,82" fill={`url(#roof-${uid})`} />
          <polygon points="26,82 154,82 150,90 30,90" fill="#b93a14" opacity="0.55" />
          <rect x="52" y="98" width="38" height="36" rx="2" fill="#27334a" />
          <rect x="97" y="96" width="38" height="22" rx="2" fill="#e8eef7" />
          <rect x="97" y="96" width="19" height="22" fill="#d3deee" />
          {/* parcels */}
          <rect x="55" y="110" width="14" height="12" fill="#d9a066" />
          <rect x="70" y="116" width="16" height="18" fill="#c78a50" />
          <rect x="56" y="122" width="12" height="12" fill="#e2b27a" />
          <rect x="60" y="62" width="30" height="11" rx="2.5" fill="#fff" opacity="0.95" />
          <text x="75" y="70.5" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#dc4a1d">
            SPX
          </text>
        </g>

        {/* SPX Hub Return Checkmark Pin */}
        {stage.hubCheck && (
          <g transform="translate(90 16)">
            <path
              d="M0 0c-8 0-14 6-14 13 0 10 14 22 14 22s14-12 14-22c0-7-6-13-14-13z"
              fill="#16a34a"
              stroke="#fff"
              strokeWidth="2"
            />
            <path
              d="M-5 13l3.5 3.5L6 9"
              fill="none"
              stroke="#fff"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        )}

        {/* Customer house */}
        <g filter={`url(#shadow-${uid})`}>
          <rect x="304" y="216" width="70" height="46" rx="3" fill="#fff4e3" />
          <polygon points="296,220 339,190 382,220" fill="#c8553a" />
          <polygon points="296,220 382,220 378,226 300,226" fill="#9c3d27" opacity="0.5" />
          <rect x="330" y="236" width="16" height="26" rx="2" fill="#8a5a36" />
          <rect x="311" y="228" width="13" height="12" rx="1.5" fill="#cfe4f7" />
          <rect x="354" y="228" width="13" height="12" rx="1.5" fill="#cfe4f7" />
          <circle cx="344" cy="250" r="1.2" fill="#f3c06b" />
        </g>
        {[
          [298, 262],
          [380, 262],
        ].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="6" fill="#6fb36a" />
        ))}

        {/* Destination pin (Customer house — hidden when returning to SPX Hub) */}
        {!stage.hubCheck && (
          <g transform="translate(339 170)">
            <path
              d="M0 0c-8 0-14 6-14 13 0 10 14 22 14 22s14-12 14-22c0-7-6-13-14-13z"
              fill={stage.arrived ? "#16a34a" : "#f97316"}
              stroke="#fff"
              strokeWidth="2"
            />
            {stage.arrived ? (
              <path d="M-5 13l3.5 3.5L6 9" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            ) : (
              <circle cx="0" cy="13" r="4.5" fill="#fff" />
            )}
          </g>
        )}

        {/* Rider */}
        <g
          className={stage.returning && stage.moving ? undefined : `dj-move-${uid}`}
          style={{ transform: `translate(${pos.x}px, ${pos.y}px)` }}
        >
          {stage.moving && (
            <circle r="14" cy="6" fill="none" stroke={tone.ring} strokeWidth="2" className={`dj-pulse-${uid}`} />
          )}
          <ellipse cx="0" cy="13" rx="17" ry="4" fill="#000" opacity="0.14" />
          <g className={stage.moving ? `dj-bob-${uid}` : undefined}>
            <g transform={`scale(${flip} 1)`}>
              {/* motion speed lines when riding */}
              {stage.moving && (
                <g stroke="#f97316" strokeWidth="1.6" strokeLinecap="round" opacity="0.75">
                  <line x1="-26" y1="-6" x2="-34" y2="-6" />
                  <line x1="-24" y1="0" x2="-31" y2="0" />
                  <line x1="-25" y1="6" x2="-30" y2="6" />
                </g>
              )}
              {/* delivery box */}
              <rect x="-21" y="-12" width="15" height="13" rx="2.5" fill="#ee4d2d" />
              <rect x="-21" y="-12" width="15" height="4" rx="2" fill="#c93a1d" />
              <text x="-13.5" y="-1.5" textAnchor="middle" fontSize="5" fontWeight="800" fill="#fff">
                SPX
              </text>
              {/* scooter */}
              <path d="M-9 4h20l4-9h-5l-3 5h-10z" fill="#1f2937" />
              <path d="M4 -12l5 0 2 8" fill="none" stroke="#334155" strokeWidth="2.2" strokeLinecap="round" />
              <circle cx="-10" cy="9" r="5.4" fill="#111827" />
              <circle cx="-10" cy="9" r="2.1" fill="#d1d5db" />
              <circle cx="13" cy="9" r="5.4" fill="#111827" />
              <circle cx="13" cy="9" r="2.1" fill="#d1d5db" />
              {/* rider */}
              <path d="M-4 -13l4 -2 7 1 2 9-5 3-6-1z" fill="#ee4d2d" />
              <path d="M5 -9l5 3" stroke="#f3b58a" strokeWidth="2.4" strokeLinecap="round" />
              <circle cx="0" cy="-20" r="5" fill="#f3b58a" />
              <path d="M-5.4 -20.5a5.4 5.2 0 0 1 10.8 0z" fill="#ee4d2d" />
              <rect x="-5.6" y="-21" width="11.2" height="2" fill="#c93a1d" />
            </g>
          </g>
        </g>

        {/* Labels */}
        <g>
          <rect x="12" y="12" width="64" height="20" rx="6" fill="#fff" opacity="0.94" stroke="#e7dac8" />
          <circle cx="24" cy="22" r="3.4" fill={stage.hubCheck ? "#16a34a" : "#dc4a1d"} />
          <text x="32" y="25.6" fontSize="9.5" fontWeight="800" fill="#1e293b">
            SPX Hub
          </text>
        </g>
        <g>
          <rect x="316" y="272" width="74" height="20" rx="6" fill="#fff" opacity="0.94" stroke="#e7dac8" />
          <circle cx="328" cy="282" r="3.4" fill={stage.arrived ? "#16a34a" : "#94a3b8"} />
          <text x="336" y="285.6" fontSize="9.5" fontWeight="800" fill="#1e293b">
            Customer
          </text>
        </g>
        <g transform={`translate(${Math.min(Math.max(pos.x - 18, 8), 392 - 40)} ${Math.max(pos.y - 52, 38)})`} className={`dj-move-${uid}`}>
          <rect width="40" height="16" rx="5" fill="#fff" opacity="0.96" stroke="#fed7aa" />
          <text x="20" y="11.6" textAnchor="middle" fontSize="8.8" fontWeight="800" fill="#c2410c">
            Rider
          </text>
        </g>

        {/* Live status chip */}
        <g transform="translate(12 270)">
          <rect width={chipW} height="22" rx="11" fill="#fff" opacity="0.96" stroke={tone.ring} strokeOpacity="0.5" />
          <circle cx="12" cy="11" r="3.8" fill={tone.dot} />
          <text x="22" y="14.6" fontSize="9.5" fontWeight="800" fill={tone.text}>
            {stage.label}
          </text>
        </g>
      </svg>
    </div>
  );
}
