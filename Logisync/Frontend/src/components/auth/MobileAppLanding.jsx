import { useEffect, useRef, useState } from "react";
import { SPX_LOGO_DATA_URL } from "../../data/spxLogo.js";
import spxMobileHero from "../../assets/spx-mobile-hero.jpg";
import Icon from "../Icon.jsx";

const MOBILE_SLIDES = [
  {
    id: "verify-deliver",
    badgeLeft: { icon: "shield-check", label: "Hub Verified", tone: "emerald" },
    badgeRight: { icon: "qr-code", label: "QR Synced", tone: "orange" },
    headlineTop: "Delivery,",
    headlineAccent: "simplified.",
    subtitle: "Parcel verification, QR dispatch, and real-time delivery sync for SPX Express Hub.",
  },
  {
    id: "video-proof",
    badgeLeft: { icon: "video", label: "Video Proof", tone: "orange" },
    badgeRight: { icon: "circle-check", label: "100% Checked", tone: "emerald" },
    headlineTop: "Packing proof,",
    headlineAccent: "hub verified.",
    subtitle: "Sellers upload packing videos and Coordinators clear every parcel before dispatch.",
  },
  {
    id: "last-mile",
    badgeLeft: { icon: "truck", label: "Last-Mile Sync", tone: "orange" },
    badgeRight: { icon: "calendar-check", label: "Smart Retry", tone: "emerald" },
    headlineTop: "Every parcel,",
    headlineAccent: "always on track.",
    subtitle: "Scan unified QR waybills for instant delivery proof, reschedules, and hub returns.",
  },
];

const MINI_WORKFLOW = [
  { icon: "box", label: "Book" },
  { icon: "video", label: "Video" },
  { icon: "shield-check", label: "Verify" },
  { icon: "truck", label: "Deliver" },
];

const ROLE_CARDS = [
  {
    role: "Seller",
    icon: "store",
    badgeBg: "bg-[#fff1ec] text-[#ee4d2d]",
    desc: "Book parcels & upload packing video proof.",
  },
  {
    role: "Coordinator",
    icon: "clipboard-check",
    badgeBg: "bg-slate-100 text-slate-800",
    desc: "Verify videos, clear dispatch & monitor rates.",
  },
  {
    role: "SPX Rider",
    icon: "scan-line",
    badgeBg: "bg-emerald-50 text-emerald-600",
    desc: "Scan QR waybills & submit doorstep proof.",
  },
];

const EXPANDED_DRAWER_MAX_PX = 324;
const DRAG_DISTANCE_PX = 200;

/**
 * Non-scrollable (100dvh) native-app-style mobile landing screen for LogiSync × SPX Express.
 * Features a single bottom Help button and an interactive draggable bottom sheet
 * revealing the 4-step workflow and portal roles without scrolling the page.
 * Desktop landing (>= 821px) and Login logic remain untouched.
 */
export default function MobileAppLanding({ visible, onSignIn, onContact }) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [dragProgress, setDragProgress] = useState(null); // 0..1 while actively dragging, null when snapped

  const gestureRef = useRef({
    active: false,
    axis: null, // 'x' | 'y' | null
    startX: 0,
    startY: 0,
    startProgress: 0,
    lastProgress: 0,
    captured: false,
  });
  const suppressClickRef = useRef(false);

  // Pause auto-rotating slides while the user is exploring the expanded sheet
  useEffect(() => {
    if (!visible || expanded) return;
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % MOBILE_SLIDES.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [visible, expanded]);

  const active = MOBILE_SLIDES[slideIdx] || MOBILE_SLIDES[0];
  const progress = dragProgress !== null ? dragProgress : expanded ? 1 : 0;
  const isDragging = dragProgress !== null;

  // Horizontal swipe handler on the top hero stage (changes feature highlight slides)
  const heroTouchX = useRef(null);
  const handleHeroTouchStart = (e) => {
    heroTouchX.current = e.touches?.[0]?.clientX ?? null;
  };
  const handleHeroTouchEnd = (e) => {
    if (heroTouchX.current === null) return;
    const endX = e.changedTouches?.[0]?.clientX ?? heroTouchX.current;
    const dx = endX - heroTouchX.current;
    heroTouchX.current = null;
    if (Math.abs(dx) < 36) return;
    setSlideIdx((prev) =>
      dx < 0 ? (prev + 1) % MOBILE_SLIDES.length : (prev - 1 + MOBILE_SLIDES.length) % MOBILE_SLIDES.length
    );
  };

  // Unified touch + mouse pointer drag handlers for the bottom sheet
  const beginSheetDrag = (clientX, clientY) => {
    const startP = expanded ? 1 : 0;
    suppressClickRef.current = false;
    gestureRef.current = {
      active: true,
      axis: null,
      startX: clientX,
      startY: clientY,
      startProgress: startP,
      lastProgress: startP,
      captured: false,
    };
  };

  const moveSheetDrag = (e) => {
    const g = gestureRef.current;
    if (!g.active) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (!g.axis) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      g.axis = Math.abs(dy) >= Math.abs(dx) ? "y" : "x";
      if (g.axis === "y" && !g.captured) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
          g.captured = true;
        } catch {}
      }
    }

    if (g.axis === "y") {
      suppressClickRef.current = true;
      const next = Math.max(0, Math.min(1, g.startProgress + -dy / DRAG_DISTANCE_PX));
      g.lastProgress = next;
      setDragProgress(next);
    }
  };

  const endSheetDrag = (e) => {
    const g = gestureRef.current;
    if (!g.active) return;
    g.active = false;

    if (g.captured) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      g.captured = false;
    }

    if (g.axis === "x") {
      const dx = e.clientX - g.startX;
      if (Math.abs(dx) >= 36) {
        setSlideIdx((prev) =>
          dx < 0 ? (prev + 1) % MOBILE_SLIDES.length : (prev - 1 + MOBILE_SLIDES.length) % MOBILE_SLIDES.length
        );
      }
      setDragProgress(null);
      return;
    }

    if (g.axis === "y") {
      const deltaProgress = g.lastProgress - g.startProgress;
      if (g.startProgress === 0) {
        setExpanded(deltaProgress > 0.22 || g.lastProgress > 0.45);
      } else {
        setExpanded(!(deltaProgress < -0.22 || g.lastProgress < 0.55));
      }
      setDragProgress(null);
      return;
    }

    setDragProgress(null);
  };

  const handleSheetPointerDown = (e) => {
    // Do not hijack clicks on interactive buttons inside the sheet
    if (e.target.closest("button[data-no-drag]")) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    beginSheetDrag(e.clientX, e.clientY);
  };

  const handleSheetPointerMove = (e) => {
    moveSheetDrag(e);
  };

  const handleSheetPointerUp = (e) => {
    endSheetDrag(e);
  };

  const toggleExpanded = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    setDragProgress(null);
    setExpanded((prev) => !prev);
  };

  return (
    <div
      className={`relative flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden bg-[#f1481e] text-slate-900 select-none transition-opacity duration-300 ${
        visible ? "visible opacity-100" : "pointer-events-none invisible opacity-0"
      }`}
    >
      {/* TOP BRAND HERO STAGE — SPX Express vibrant orange + Packsy concentric rings + Grab 3D courier */}
      <div
        onTouchStart={handleHeroTouchStart}
        onTouchEnd={handleHeroTouchEnd}
        onClick={expanded ? () => setExpanded(false) : undefined}
        className="relative flex min-h-0 flex-1 flex-col justify-between overflow-hidden bg-gradient-to-b from-[#f1481e] via-[#ee461c] to-[#db3b16] px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-[338px]"
      >
        {/* Packsy-inspired subtle concentric radar rings */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 bottom-[310px] flex items-center justify-center overflow-hidden"
        >
          <div className="h-[225px] w-[225px] rounded-full border border-white/[0.14]" />
          <div className="absolute h-[325px] w-[325px] rounded-full border border-white/[0.10]" />
          <div className="absolute h-[435px] w-[435px] rounded-full border border-white/[0.07]" />
          <div className="absolute h-[555px] w-[555px] rounded-full border border-white/[0.04]" />
          <div className="absolute h-[270px] w-[270px] rounded-full bg-amber-300/15 blur-3xl" />
        </div>

        {/* Clean Centered Brand Header (single Help CTA stays in bottom sheet) */}
        <header className="relative z-10 flex items-center justify-center pt-1.5">
          <div className="flex items-center gap-2.5">
            <img
              src={SPX_LOGO_DATA_URL}
              alt="SPX Express"
              draggable={false}
              className="h-6 w-auto object-contain brightness-0 invert"
            />
            <span className="h-4 w-px bg-white/35" aria-hidden="true" />
            <div className="leading-none">
              <span className="block text-[15px] font-black tracking-tight text-white">
                LogiSync
              </span>
              <span className="mt-0.5 block text-[9px] font-bold uppercase tracking-[0.14em] text-white/85">
                Trece Martires Hub
              </span>
            </div>
          </div>
        </header>

        {/* 3D SPX Express Courier Centerpiece + Floating Micro Status Chips */}
        <div
          className="relative z-10 flex min-h-0 flex-1 items-center justify-center py-2"
          style={{
            transform: `scale(${1 - progress * 0.06}) translateY(${-progress * 10}px)`,
            opacity: 1 - progress * 0.35,
            transition: isDragging
              ? "none"
              : "transform 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease",
          }}
        >
          <div className="relative flex h-full max-h-[280px] w-full max-w-[300px] items-center justify-center">
            <img
              src={spxMobileHero}
              alt="SPX Express verified courier delivery"
              draggable={false}
              className="h-full max-h-[264px] w-auto max-w-full object-contain drop-shadow-[0_18px_28px_rgba(120,24,6,0.28)]"
              style={{
                WebkitMaskImage:
                  "radial-gradient(closest-side, rgba(0,0,0,1) 74%, rgba(0,0,0,0) 100%)",
                maskImage:
                  "radial-gradient(closest-side, rgba(0,0,0,1) 74%, rgba(0,0,0,0) 100%)",
              }}
            />

            {/* Top-left floating pill chip */}
            <div className="pointer-events-none absolute top-1 left-0 flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[10.5px] font-extrabold text-slate-800 shadow-lg shadow-orange-950/15 backdrop-blur-sm transition-all duration-300">
              <span
                className={`flex h-4 w-4 items-center justify-center rounded-full ${
                  active.badgeLeft.tone === "emerald"
                    ? "bg-emerald-500 text-white"
                    : "bg-[#ee4d2d] text-white"
                }`}
              >
                <Icon name={active.badgeLeft.icon} className="text-[9px]" />
              </span>
              <span>{active.badgeLeft.label}</span>
            </div>

            {/* Bottom-right floating pill chip */}
            <div className="pointer-events-none absolute right-0 bottom-1 flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[10.5px] font-extrabold text-slate-800 shadow-lg shadow-orange-950/15 backdrop-blur-sm transition-all duration-300">
              <span
                className={`flex h-4 w-4 items-center justify-center rounded-full ${
                  active.badgeRight.tone === "emerald"
                    ? "bg-emerald-500 text-white"
                    : "bg-[#ee4d2d] text-white"
                }`}
              >
                <Icon name={active.badgeRight.icon} className="text-[9px]" />
              </span>
              <span>{active.badgeRight.label}</span>
            </div>
          </div>
        </div>

        {/* Dim scrim when bottom sheet is dragged/expanded (tap anywhere on hero to collapse) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 bg-slate-950"
          style={{
            opacity: progress * 0.24,
            transition: isDragging ? "none" : "opacity 320ms ease",
          }}
        />
      </div>

      {/* INTERACTIVE DRAGGABLE CURVED WHITE BOTTOM SHEET */}
      <section
        aria-label="Welcome to LogiSync"
        onPointerDown={handleSheetPointerDown}
        onPointerMove={handleSheetPointerMove}
        onPointerUp={handleSheetPointerUp}
        onPointerCancel={handleSheetPointerUp}
        className="absolute inset-x-0 bottom-0 z-30 flex max-h-[88dvh] flex-col rounded-t-[32px] bg-white px-6 pt-2.5 pb-[max(1.15rem,env(safe-area-inset-bottom))] shadow-[0_-16px_42px_rgba(124,25,6,0.26)] touch-none"
      >
        {/* Interactive Drag Handle + Subtle Hint (works with both drag and tap) */}
        <button
          type="button"
          onClick={toggleExpanded}
          aria-expanded={expanded}
          aria-label={expanded ? "Collapse hub overview" : "Expand hub overview"}
          className="group mx-auto mb-2.5 flex flex-col items-center gap-1 rounded-xl px-5 py-1 focus:outline-none"
        >
          <span
            className={`block h-1.5 w-11 rounded-full transition-colors duration-200 ${
              expanded ? "bg-[#ee4d2d]/70" : "bg-slate-300 group-hover:bg-slate-400"
            }`}
          />
          <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-wide text-slate-400">
            <Icon
              name={expanded ? "chevron-down" : "chevron-up"}
              className="text-[10px] text-[#ee4d2d]"
            />
            <span>{expanded ? "Drag down to close" : "Drag up for hub info"}</span>
          </span>
        </button>

        {/* Dynamic Onboarding Copy (Always visible cleanly at top of sheet) */}
        <div className="shrink-0 text-center">
          <h1
            className="font-black leading-[1.12] tracking-tight text-slate-900"
            style={{
              fontSize: `${26 - progress * 4}px`,
              transition: isDragging ? "none" : "font-size 300ms ease",
            }}
          >
            {progress > 0.65 ? (
              <span>
                How <span className="text-[#ee4d2d]">LogiSync</span> Works
              </span>
            ) : (
              <>
                <span className="block">{active.headlineTop}</span>
                <span className="text-[#ee4d2d]">{active.headlineAccent}</span>
              </>
            )}
          </h1>

          {/* Collapsed subtitle + slide dots (gracefully fold away as expanded drawer opens) */}
          <div
            className="overflow-hidden"
            style={{
              maxHeight: `${Math.round((1 - progress) * 78)}px`,
              opacity: Math.max(0, 1 - progress * 1.6),
              transition: isDragging
                ? "none"
                : "max-height 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease",
            }}
          >
            <p className="mx-auto mt-2 max-w-[310px] min-h-[38px] text-[13px] font-medium leading-[1.42] text-slate-500">
              {active.subtitle}
            </p>

            <div
              className="mt-3 mb-1 flex items-center justify-center gap-1.5"
              role="tablist"
              aria-label="Feature highlights"
            >
              {MOBILE_SLIDES.map((s, idx) => {
                const isCurrent = idx === slideIdx;
                return (
                  <button
                    key={s.id}
                    type="button"
                    data-no-drag="true"
                    role="tab"
                    aria-selected={isCurrent}
                    aria-label={`Highlight ${idx + 1}`}
                    onClick={() => setSlideIdx(idx)}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      isCurrent ? "w-6 bg-[#ee4d2d]" : "w-1.5 bg-slate-200 hover:bg-slate-300"
                    }`}
                  />
                );
              })}
            </div>
          </div>
        </div>

        {/* EXPANDABLE HUB & WORKFLOW DRAWER (Driven smoothly by drag progress 0..1) */}
        <div
          aria-hidden={!expanded && !isDragging}
          className="overflow-hidden"
          style={{
            maxHeight: `${Math.round(progress * EXPANDED_DRAWER_MAX_PX)}px`,
            opacity: Math.max(0, (progress - 0.12) / 0.88),
            transition: isDragging
              ? "none"
              : "max-height 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease",
          }}
        >
          <div className="pt-3 pb-2 space-y-2.5">
            {/* Compact 4-Step SPX Chain of Custody */}
            <div className="rounded-2xl border border-orange-100/90 bg-[#fff8f5] px-3 py-2.5">
              <div className="grid grid-cols-4 gap-1 text-center">
                {MINI_WORKFLOW.map((step, idx) => (
                  <div key={step.label} className="relative flex flex-col items-center">
                    {idx < MINI_WORKFLOW.length - 1 && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-3.5 left-[64%] h-[2px] w-[72%] bg-orange-200"
                      />
                    )}
                    <span className="relative z-10 flex h-7 w-7 items-center justify-center rounded-full bg-[#ee4d2d] text-[11px] text-white shadow-sm">
                      <Icon name={step.icon} />
                    </span>
                    <span className="mt-1 text-[10.5px] font-extrabold text-slate-700">
                      {step.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* 3 Connected Portal Roles */}
            <div className="space-y-1.5">
              {ROLE_CARDS.map((item) => (
                <div
                  key={item.role}
                  className="flex items-center gap-2.5 rounded-2xl border border-slate-100 bg-slate-50/80 px-3 py-2"
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[13px] ${item.badgeBg}`}
                  >
                    <Icon name={item.icon} />
                  </span>
                  <div className="min-w-0 leading-tight">
                    <div className="text-[12px] font-extrabold text-slate-900">{item.role}</div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500 line-clamp-1">
                      {item.desc}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Hub Location & Hours Strip */}
            <div className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100/80 px-3 py-1.5 text-[10.5px] font-bold text-slate-600">
              <Icon name="map-pin" className="text-[11px] text-[#ee4d2d]" />
              <span>Trece Martires Hub, Cavite</span>
              <span className="text-slate-300">•</span>
              <span>Mon–Sat, 8AM–6PM</span>
            </div>
          </div>
        </div>

        {/* Thumb-Zone Anchored CTA Stack (Always reachable — single Help CTA kept here) */}
        <div className="mt-3 shrink-0 space-y-2.5">
          <button
            type="button"
            data-no-drag="true"
            onClick={onSignIn}
            className="flex h-[50px] w-full items-center justify-center gap-2 rounded-full bg-[#ee4d2d] px-6 text-[15px] font-extrabold text-white shadow-[0_10px_24px_rgba(238,77,45,0.34)] transition active:scale-[0.985] hover:bg-[#d94122]"
          >
            <span>Sign In</span>
            <Icon name="arrow-right" className="text-[14px]" />
          </button>

          <button
            type="button"
            data-no-drag="true"
            onClick={onContact}
            className="flex h-[44px] w-full items-center justify-center gap-2 rounded-full border border-orange-100 bg-[#fff4ef] px-6 text-[13.5px] font-bold text-[#d9482b] transition active:scale-[0.985] hover:bg-[#ffe8de]"
          >
            <Icon name="headset" className="text-[13px]" />
            <span>Need Help? Contact Hub</span>
          </button>
        </div>

        {/* Subtle SPX Express Footer Attribution */}
        <div className="mt-3.5 shrink-0 flex items-center justify-center gap-1.5 text-[10.5px] font-semibold text-slate-400">
          <span>Developed for</span>
          <img
            src={SPX_LOGO_DATA_URL}
            alt="SPX Express"
            draggable={false}
            className="h-3.5 w-auto object-contain opacity-90"
          />
          <span>· Verify &amp; Deliver</span>
        </div>
      </section>
    </div>
  );
}
