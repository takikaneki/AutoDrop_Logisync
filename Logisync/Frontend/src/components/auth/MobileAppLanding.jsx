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

const MAX_DRAG_LIFT_PX = 148;
const SIGN_IN_TRIGGER_PX = 68;

/**
 * Non-scrollable (100dvh) native-app-style mobile landing screen for LogiSync × SPX Express.
 * Single Help CTA in the bottom sheet; dragging/swiping the white sheet upward
 * smoothly transitions directly into the existing Sign In screen.
 * Desktop landing (>= 821px) and Login logic remain untouched.
 */
export default function MobileAppLanding({ visible, onSignIn, onContact }) {
  const [slideIdx, setSlideIdx] = useState(0);
  const [dragLiftPx, setDragLiftPx] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [launching, setLaunching] = useState(false);

  const gestureRef = useRef({
    active: false,
    axis: null, // 'x' | 'y' | null
    startX: 0,
    startY: 0,
    lastLift: 0,
    captured: false,
  });

  useEffect(() => {
    if (!visible || launching) return;
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % MOBILE_SLIDES.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [visible, launching]);

  const active = MOBILE_SLIDES[slideIdx] || MOBILE_SLIDES[0];

  const triggerSwipeSignIn = () => {
    if (launching) return;
    setLaunching(true);
    setDragLiftPx(MAX_DRAG_LIFT_PX);
    onSignIn?.();
  };

  // Horizontal swipe on hero changes highlight slide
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

  // Sheet gesture: drag UP to launch Sign In directly; swipe LEFT/RIGHT to change slides
  const handleSheetPointerDown = (e) => {
    if (launching) return;
    if (e.target.closest("button[data-no-drag]")) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    gestureRef.current = {
      active: true,
      axis: null,
      startX: e.clientX,
      startY: e.clientY,
      lastLift: 0,
      captured: false,
    };
  };

  const handleSheetPointerMove = (e) => {
    const g = gestureRef.current;
    if (!g.active || launching) return;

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
        setIsDragging(true);
      }
    }

    if (g.axis === "y") {
      // Smooth upward follow with gentle resistance if pulled slightly down
      const lift = dy < 0 ? Math.min(MAX_DRAG_LIFT_PX, -dy * 0.92) : Math.max(-14, -dy * 0.18);
      g.lastLift = lift;
      setDragLiftPx(lift);
    }
  };

  const handleSheetPointerUp = (e) => {
    const g = gestureRef.current;
    if (!g.active) return;
    g.active = false;
    setIsDragging(false);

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
      setDragLiftPx(0);
      return;
    }

    if (g.axis === "y" && g.lastLift >= SIGN_IN_TRIGGER_PX) {
      triggerSwipeSignIn();
      return;
    }

    setDragLiftPx(0);
  };

  const liftProgress = Math.max(0, Math.min(1, dragLiftPx / MAX_DRAG_LIFT_PX));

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
        className="relative flex min-h-0 flex-1 flex-col justify-between overflow-hidden bg-gradient-to-b from-[#f1481e] via-[#ee461c] to-[#db3b16] px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-5"
      >
        {/* Packsy-inspired subtle concentric radar rings */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
        >
          <div className="h-[230px] w-[230px] rounded-full border border-white/[0.14]" />
          <div className="absolute h-[330px] w-[330px] rounded-full border border-white/[0.10]" />
          <div className="absolute h-[440px] w-[440px] rounded-full border border-white/[0.07]" />
          <div className="absolute h-[560px] w-[560px] rounded-full border border-white/[0.04]" />
          <div className="absolute h-[280px] w-[280px] rounded-full bg-amber-300/15 blur-3xl" />
        </div>

        {/* Clean Centered Brand Header (single Help button kept at the bottom) */}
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
            transform: `scale(${1 - liftProgress * 0.06}) translateY(${-liftProgress * 12}px)`,
            opacity: 1 - liftProgress * 0.45,
            transition: isDragging
              ? "none"
              : "transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease",
          }}
        >
          <div className="relative flex h-full max-h-[290px] w-full max-w-[300px] items-center justify-center">
            <img
              src={spxMobileHero}
              alt="SPX Express verified courier delivery"
              draggable={false}
              className="h-full max-h-[270px] w-auto max-w-full object-contain drop-shadow-[0_18px_28px_rgba(120,24,6,0.28)]"
              style={{
                WebkitMaskImage:
                  "radial-gradient(closest-side, rgba(0,0,0,1) 74%, rgba(0,0,0,0) 100%)",
                maskImage:
                  "radial-gradient(closest-side, rgba(0,0,0,1) 74%, rgba(0,0,0,0) 100%)",
              }}
            />

            {/* Top-left floating pill chip */}
            <div className="pointer-events-none absolute top-2 left-0 flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[10.5px] font-extrabold text-slate-800 shadow-lg shadow-orange-950/15 backdrop-blur-sm transition-all duration-300">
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
            <div className="pointer-events-none absolute right-0 bottom-2 flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[10.5px] font-extrabold text-slate-800 shadow-lg shadow-orange-950/15 backdrop-blur-sm transition-all duration-300">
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
      </div>

      {/* BOTTOM CURVED WHITE ACTION SHEET (Swipe/drag up to Sign In directly — no text hint) */}
      <section
        aria-label="Welcome to LogiSync"
        onPointerDown={handleSheetPointerDown}
        onPointerMove={handleSheetPointerMove}
        onPointerUp={handleSheetPointerUp}
        onPointerCancel={handleSheetPointerUp}
        className="relative z-20 -mt-5 -mb-[160px] shrink-0 rounded-t-[32px] bg-white px-6 pt-3.5 pb-[calc(max(1.25rem,env(safe-area-inset-bottom))+160px)] shadow-[0_-14px_36px_rgba(124,25,6,0.22)] touch-none"
        style={{
          transform: `translateY(${-dragLiftPx}px)`,
          transition: isDragging
            ? "none"
            : "transform 340ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        {/* Minimalist pill handle (no text label) */}
        <div
          aria-hidden="true"
          className={`mx-auto mb-4 h-1 w-10 rounded-full transition-colors duration-200 ${
            dragLiftPx > 12 ? "bg-[#ee4d2d]/60" : "bg-slate-200"
          }`}
        />

        {/* Dynamic Onboarding Copy */}
        <div className="text-center">
          <h1 className="text-[26px] font-black leading-[1.12] tracking-tight text-slate-900">
            <span className="block">{active.headlineTop}</span>
            <span className="text-[#ee4d2d]">{active.headlineAccent}</span>
          </h1>
          <p className="mx-auto mt-2.5 max-w-[310px] min-h-[40px] text-[13px] font-medium leading-[1.45] text-slate-500">
            {active.subtitle}
          </p>
        </div>

        {/* Interactive Slide Dots */}
        <div
          className="mt-3.5 mb-5 flex items-center justify-center gap-1.5"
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

        {/* Thumb-Zone CTA Stack (single Help CTA) */}
        <div className="space-y-2.5">
          <button
            type="button"
            data-no-drag="true"
            onClick={onSignIn}
            className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#ee4d2d] px-6 text-[15.5px] font-extrabold text-white shadow-[0_10px_24px_rgba(238,77,45,0.34)] transition active:scale-[0.985] hover:bg-[#d94122]"
          >
            <span>Sign In</span>
            <Icon name="arrow-right" className="text-[14px]" />
          </button>

          <button
            type="button"
            data-no-drag="true"
            onClick={onContact}
            className="flex h-[46px] w-full items-center justify-center gap-2 rounded-full border border-orange-100 bg-[#fff4ef] px-6 text-[13.5px] font-bold text-[#d9482b] transition active:scale-[0.985] hover:bg-[#ffe8de]"
          >
            <Icon name="headset" className="text-[13px]" />
            <span>Need Help? Contact Hub</span>
          </button>
        </div>

        {/* Subtle SPX Express Footer Attribution */}
        <div className="mt-4 flex items-center justify-center gap-1.5 text-[10.5px] font-semibold text-slate-400">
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
