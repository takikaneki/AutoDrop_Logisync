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

/**
 * Non-scrollable (100dvh) native-app-style mobile landing screen for LogiSync × SPX Express.
 * Inspired by Grab, Shopee/SPX Express, Lalamove, and Packsy mobile welcome screens.
 * Shown exclusively on mobile viewports (< 821px); Desktop landing and Login logic remain untouched.
 */
export default function MobileAppLanding({ visible, onSignIn, onContact }) {
  const [slideIdx, setSlideIdx] = useState(0);
  const touchStartX = useRef(null);

  useEffect(() => {
    if (!visible) return;
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % MOBILE_SLIDES.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [visible]);

  const active = MOBILE_SLIDES[slideIdx] || MOBILE_SLIDES[0];

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches?.[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches?.[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 36) return;
    if (delta < 0) {
      setSlideIdx((prev) => (prev + 1) % MOBILE_SLIDES.length);
    } else {
      setSlideIdx((prev) => (prev - 1 + MOBILE_SLIDES.length) % MOBILE_SLIDES.length);
    }
  };

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className={`flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden bg-[#f1481e] text-slate-900 select-none transition-opacity duration-300 ${
        visible ? "visible opacity-100" : "pointer-events-none invisible opacity-0"
      }`}
    >
      {/* TOP BRAND HERO STAGE — SPX Express vibrant orange + Packsy concentric rings + Grab 3D courier */}
      <div className="relative flex min-h-0 flex-1 flex-col justify-between overflow-hidden bg-gradient-to-b from-[#f1481e] via-[#ee461c] to-[#db3b16] px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-4">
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

        {/* Minimal App Top Bar (SPX Express × LogiSync branding + Help chip) */}
        <header className="relative z-10 flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2.5">
            <img
              src={SPX_LOGO_DATA_URL}
              alt="SPX Express"
              draggable={false}
              className="h-6 w-auto object-contain brightness-0 invert"
            />
            <span className="h-4 w-px bg-white/30" aria-hidden="true" />
            <div className="leading-none">
              <span className="block text-[15px] font-black tracking-tight text-white">
                LogiSync
              </span>
              <span className="mt-0.5 block text-[9px] font-bold uppercase tracking-[0.14em] text-white/80">
                Trece Martires Hub
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onContact}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 py-1.5 text-[11.5px] font-bold text-white backdrop-blur-md transition active:scale-95 hover:bg-white/25"
          >
            <Icon name="headset" className="text-[12px]" />
            <span>Help</span>
          </button>
        </header>

        {/* 3D SPX Express Courier Centerpiece + Floating Micro Status Chips */}
        <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center py-2">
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

      {/* BOTTOM CURVED WHITE ACTION SHEET (Grab / Shopee native app style) */}
      <section
        aria-label="Welcome to LogiSync"
        className="relative z-20 -mt-5 shrink-0 rounded-t-[32px] bg-white px-6 pt-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_-14px_36px_rgba(124,25,6,0.22)]"
      >
        {/* Subtle handle pill */}
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-slate-200" aria-hidden="true" />

        {/* Dynamic Onboarding Copy (2-line crisp typography, zero overflow) */}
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

        {/* Thumb-Zone CTA Stack */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onSignIn}
            className="flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-[#ee4d2d] px-6 text-[15.5px] font-extrabold text-white shadow-[0_10px_24px_rgba(238,77,45,0.34)] transition active:scale-[0.985] hover:bg-[#d94122]"
          >
            <span>Sign In</span>
            <Icon name="arrow-right" className="text-[14px]" />
          </button>

          <button
            type="button"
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
