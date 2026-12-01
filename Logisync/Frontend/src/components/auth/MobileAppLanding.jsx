import { useEffect, useRef, useState } from "react";
import { SPX_LOGO_DATA_URL } from "../../data/spxLogo.js";
import Icon from "../Icon.jsx";

const MOBILE_SLIDES = [
  {
    id: "smart-shipping",
    image: "/images/spx-truck-road.jpg",
    imagePosition: "object-center",
    headlineTop: "Smart Shipping",
    headlineBottom: "Made Simple",
    subtitle: "Stay updated every step of the way with live hub verification and SPX parcel tracking.",
  },
  {
    id: "hub-verified",
    image: "/images/spx-sorting-center.jpg",
    imagePosition: "object-center",
    headlineTop: "Packing Proof,",
    headlineBottom: "Hub Verified",
    subtitle: "Sellers upload pre-dispatch packing videos cleared directly by SPX Trece Martires Hub.",
  },
  {
    id: "fast-riders",
    image: "/images/spx-riders-moto.jpg",
    imagePosition: "object-center",
    headlineTop: "Every Parcel,",
    headlineBottom: "Always On Track",
    subtitle: "Scan unified QR waybills for fast rider dispatch, smart retries, and doorstep proof.",
  },
];

const KNOB_SIZE = 46;
const TRACK_PAD = 6;
const SPLASH_DURATION_MS = 1050;

/**
 * Full-bleed native-app splash loader (GoTyme / JoyRide style) in vibrant SPX Express orange.
 */
function MobileSplashLoader({ progress, exiting }) {
  return (
    <div
      aria-label="Loading LogiSync"
      className={`fixed inset-0 z-50 flex h-[100dvh] max-h-[100dvh] w-full flex-col justify-between overflow-hidden bg-gradient-to-b from-[#f55427] via-[#ee4d2d] to-[#d93b1a] px-6 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-white transition-all duration-400 ease-out ${
        exiting ? "pointer-events-none scale-[1.03] opacity-0" : "scale-100 opacity-100"
      }`}
    >
      {/* Subtle concentric glow rings */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
      >
        <div className="h-[240px] w-[240px] rounded-full border border-white/[0.12]" />
        <div className="absolute h-[360px] w-[360px] rounded-full border border-white/[0.08]" />
        <div className="absolute h-[500px] w-[500px] rounded-full border border-white/[0.05]" />
        <div className="absolute h-[260px] w-[260px] rounded-full bg-amber-300/15 blur-3xl" />
      </div>

      {/* Top spacer */}
      <div className="relative z-10 h-4" />

      {/* Center iconic brand lockup */}
      <div className="relative z-10 flex flex-col items-center text-center">
        <img
          src={SPX_LOGO_DATA_URL}
          alt="SPX Express"
          draggable={false}
          className="h-14 w-auto object-contain brightness-0 invert drop-shadow-[0_10px_24px_rgba(110,20,4,0.25)]"
        />
        <span className="mt-3 text-[26px] font-black tracking-tight text-white leading-none">
          LogiSync
        </span>
        <span className="mt-1.5 text-[10.5px] font-bold uppercase tracking-[0.22em] text-white/80">
          Verify &amp; Deliver
        </span>

        {/* Minimal slim white loading bar */}
        <div className="mt-7 h-1 w-28 overflow-hidden rounded-full bg-white/25">
          <div
            className="h-full rounded-full bg-white transition-[width] duration-100 ease-out"
            style={{ width: `${Math.max(8, progress)}%` }}
          />
        </div>
      </div>

      {/* GoTyme-inspired clean bottom hub & institution attribution */}
      <div className="relative z-10 flex flex-col items-center text-center">
        <div className="flex items-center gap-3 text-[11px] font-extrabold tracking-[0.14em] uppercase text-white/95">
          <span>SPX Express</span>
          <span className="h-3.5 w-px bg-white/40" aria-hidden="true" />
          <span>Trece Martires Hub</span>
        </div>
        <p className="mt-2 max-w-[270px] text-[10.5px] leading-relaxed font-medium text-white/75">
          Parcel Security Support &amp; Delivery Coordination System · Cavite State University
        </p>
      </div>
    </div>
  );
}

/**
 * Non-scrollable (100dvh) mobile landing screen for LogiSync × SPX Express.
 * - Plays a clean SPX orange splash loading screen on initial mobile launch.
 * - Full-bleed swipeable real SPX logistics photo carousel with text underneath.
 * - Horizontal Slide-to-Start ("Let's Get Started") pill directly opening Login.jsx.
 * - Desktop landing (>= 821px) and Login logic remain 100% untouched.
 */
export default function MobileAppLanding({ visible, onSignIn }) {
  const [splashProgress, setSplashProgress] = useState(0);
  const [splashExiting, setSplashExiting] = useState(false);
  const [splashDone, setSplashDone] = useState(false);

  const [slideIdx, setSlideIdx] = useState(0);
  const [knobX, setKnobX] = useState(0);
  const [sliding, setSliding] = useState(false);
  const [completed, setCompleted] = useState(false);

  const trackRef = useRef(null);
  const swipeStartRef = useRef({ x: null, y: null });
  const sliderRef = useRef({
    active: false,
    startClientX: 0,
    maxTravel: 0,
    moved: false,
    lastX: 0,
  });

  // Short native splash loading animation (~1.1s total)
  useEffect(() => {
    if (!visible) return;
    let rafId;
    let exitTimer;
    let doneTimer;
    const start = performance.now();

    const step = (now) => {
      const pct = Math.min(100, Math.round(((now - start) / SPLASH_DURATION_MS) * 100));
      setSplashProgress(pct);
      if (pct < 100) {
        rafId = requestAnimationFrame(step);
      } else {
        setSplashExiting(true);
        doneTimer = setTimeout(() => setSplashDone(true), 360);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(exitTimer);
      clearTimeout(doneTimer);
    };
  }, [visible]);

  // Auto-advance photo carousel once splash finishes
  useEffect(() => {
    if (!visible || !splashDone || completed) return;
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % MOBILE_SLIDES.length);
    }, 4500);
    return () => clearInterval(timer);
  }, [visible, splashDone, completed]);

  const active = MOBILE_SLIDES[slideIdx] || MOBILE_SLIDES[0];

  // Horizontal swipe across the photo / text area switches slides
  const handleStageTouchStart = (e) => {
    const t = e.touches?.[0];
    if (!t) return;
    swipeStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleStageTouchEnd = (e) => {
    const startX = swipeStartRef.current.x;
    const startY = swipeStartRef.current.y;
    swipeStartRef.current = { x: null, y: null };
    if (startX === null) return;
    const t = e.changedTouches?.[0];
    if (!t) return;
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    if (Math.abs(dx) < 36 || Math.abs(dx) < Math.abs(dy)) return;
    setSlideIdx((prev) =>
      dx < 0 ? (prev + 1) % MOBILE_SLIDES.length : (prev - 1 + MOBILE_SLIDES.length) % MOBILE_SLIDES.length
    );
  };

  const getMaxTravel = () => {
    const w = trackRef.current?.clientWidth || 300;
    return Math.max(80, w - KNOB_SIZE - TRACK_PAD * 2);
  };

  const finishSlideToSignIn = () => {
    if (completed) return;
    const maxTravel = getMaxTravel();
    setCompleted(true);
    setSliding(false);
    setKnobX(maxTravel);
    setTimeout(() => onSignIn?.(), 220);
  };

  // Interactive Slide-to-Start pointer handlers (works with touch drag, mouse drag, OR simple tap)
  const handleTrackPointerDown = (e) => {
    if (completed) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const maxTravel = getMaxTravel();
    sliderRef.current = {
      active: true,
      startClientX: e.clientX,
      maxTravel,
      moved: false,
      lastX: 0,
    };
    setSliding(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleTrackPointerMove = (e) => {
    const s = sliderRef.current;
    if (!s.active || completed) return;
    const dx = e.clientX - s.startClientX;
    if (Math.abs(dx) > 6) s.moved = true;
    const nextX = Math.max(0, Math.min(s.maxTravel, dx));
    s.lastX = nextX;
    setKnobX(nextX);
  };

  const handleTrackPointerUp = (e) => {
    const s = sliderRef.current;
    if (!s.active) return;
    s.active = false;
    setSliding(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}

    // Tap anywhere on the pill OR slide past 58% -> smoothly launch Login
    if (!s.moved || s.lastX >= s.maxTravel * 0.58) {
      finishSlideToSignIn();
      return;
    }

    // Otherwise spring smoothly back to start
    setKnobX(0);
  };

  const maxTravelNow = getMaxTravel();
  const slideRatio = maxTravelNow > 0 ? Math.max(0, Math.min(1, knobX / maxTravelNow)) : 0;

  return (
    <div
      className={`relative flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden bg-[#0c0d10] text-white select-none transition-opacity duration-300 ${
        visible ? "visible opacity-100" : "pointer-events-none invisible opacity-0"
      }`}
    >
      {/* 1. MOBILE APP SPLASH LOADING PAGE */}
      {!splashDone && (
        <MobileSplashLoader progress={splashProgress} exiting={splashExiting} />
      )}

      {/* 2. CINEMATIC AMBIENT BACKDROP + NATURAL-RATIO SPX PHOTO CAROUSEL */}
      <div
        onTouchStart={handleStageTouchStart}
        onTouchEnd={handleStageTouchEnd}
        className="relative flex min-h-0 flex-1 flex-col justify-between overflow-hidden"
      >
        {/* Soft blurred ambient backdrop driven by current slide photo (zero harsh edges) */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[66dvh] overflow-hidden">
          {MOBILE_SLIDES.map((slide, idx) => (
            <img
              key={`bg-${slide.id}`}
              src={slide.image}
              alt=""
              draggable={false}
              className={`absolute inset-0 h-full w-full object-cover blur-2xl scale-115 transition-opacity duration-700 ease-out ${
                idx === slideIdx ? "opacity-45" : "opacity-0"
              }`}
            />
          ))}
          <div className="absolute inset-0 bg-gradient-to-b from-[#0c0d10]/70 via-[#0c0d10]/35 to-[#0c0d10]" />
        </div>

        {/* Minimal top SPX × LogiSync branding (clean, zero extra badges) */}
        <header className="relative z-10 flex items-center justify-center px-5 pt-[max(1.1rem,env(safe-area-inset-top))]">
          <div className="flex items-center gap-2">
            <img
              src={SPX_LOGO_DATA_URL}
              alt="SPX Express"
              draggable={false}
              className="h-5 w-auto object-contain brightness-0 invert drop-shadow"
            />
            <span className="h-3.5 w-px bg-white/35" aria-hidden="true" />
            <div className="leading-none">
              <span className="block text-[13.5px] font-black tracking-tight text-white drop-shadow-sm">
                LogiSync
              </span>
              <span className="mt-0.5 block text-[8.5px] font-bold uppercase tracking-[0.14em] text-white/80">
                Trece Martires Hub
              </span>
            </div>
          </div>
        </header>

        {/* Full-frame natural landscape SPX photo showcase (no awkward zoom/crop) */}
        <div className="relative z-10 flex min-h-0 flex-1 items-center justify-center px-4 pt-3 pb-1">
          <div className="relative aspect-[4/3] w-full max-h-full overflow-hidden rounded-[24px] bg-[#16181e] shadow-[0_22px_50px_rgba(0,0,0,0.58)] ring-1 ring-white/15">
            {MOBILE_SLIDES.map((slide, idx) => {
              const isCurrent = idx === slideIdx;
              return (
                <img
                  key={slide.id}
                  src={slide.image}
                  alt={`${slide.headlineTop} ${slide.headlineBottom}`}
                  draggable={false}
                  className={`absolute inset-0 h-full w-full object-cover ${slide.imagePosition} transition-all duration-700 ease-out ${
                    isCurrent ? "scale-100 opacity-100" : "scale-[1.03] opacity-0"
                  }`}
                />
              );
            })}
            {/* Subtle bottom sheen inside photo frame */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/45 to-transparent"
            />
          </div>
        </div>

        {/* 3. SLEEK COMPACT LOWER COPY + SLIDE-TO-START PILL */}
        <section
          aria-label="Welcome to LogiSync"
          className="relative z-20 shrink-0 px-6 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        >
          {/* Left-aligned carousel indicators (Pic 4 style) */}
          <div
            className="mb-3.5 flex items-center gap-1.5"
            role="tablist"
            aria-label="Feature slides"
          >
            {MOBILE_SLIDES.map((s, idx) => {
              const isCurrent = idx === slideIdx;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  aria-label={`Slide ${idx + 1}`}
                  onClick={() => setSlideIdx(idx)}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    isCurrent ? "w-6 bg-[#ee4d2d]" : "w-1.5 bg-white/35 hover:bg-white/60"
                  }`}
                />
              );
            })}
          </div>

          {/* Crisp 2-line editorial headline + concise subtitle underneath the photo */}
          <h1 className="text-[28px] max-[370px]:text-[24px] font-extrabold leading-[1.12] tracking-tight text-white">
            <span className="block">{active.headlineTop}</span>
            <span className="block text-white">{active.headlineBottom}</span>
          </h1>
          <p className="mt-2.5 max-w-[300px] min-h-[38px] text-[12.5px] font-medium leading-[1.45] text-white/65">
            {active.subtitle}
          </p>

          {/* Horizontal Slide-to-Start ("Let's Get Started") Pill */}
          <div
            ref={trackRef}
            role="button"
            tabIndex={0}
            aria-label="Slide or tap to get started"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                finishSlideToSignIn();
              }
            }}
            onPointerDown={handleTrackPointerDown}
            onPointerMove={handleTrackPointerMove}
            onPointerUp={handleTrackPointerUp}
            onPointerCancel={handleTrackPointerUp}
            className="relative mt-6 flex h-[58px] w-full cursor-pointer items-center overflow-hidden rounded-full border border-white/15 bg-white/[0.10] p-1.5 backdrop-blur-md touch-none"
          >
            {/* Dynamic orange fill behind sliding knob */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 rounded-full bg-[#ee4d2d]/30"
              style={{
                width: `${knobX + KNOB_SIZE + TRACK_PAD * 2}px`,
                opacity: slideRatio > 0.02 ? 1 : 0,
                transition: sliding ? "none" : "width 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease",
              }}
            />

            {/* Centered CTA label */}
            <span
              className="pointer-events-none absolute inset-0 flex items-center justify-center pl-4 text-[14px] font-bold tracking-wide text-white/95"
              style={{
                opacity: Math.max(0, 1 - slideRatio * 1.35),
                transition: sliding ? "none" : "opacity 200ms ease",
              }}
            >
              Let&apos;s Get Started
            </span>

            {/* Right subtle chevrons (>>>) */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-5 flex items-center text-white/40"
              style={{
                opacity: Math.max(0, 1 - slideRatio * 1.6),
                transition: sliding ? "none" : "opacity 200ms ease",
              }}
            >
              <Icon name="chevron-right" className="text-[12px] opacity-45" />
              <Icon name="chevron-right" className="-ml-1 text-[12px] opacity-70" />
              <Icon name="chevron-right" className="-ml-1 text-[12px] opacity-100" />
            </div>

            {/* Draggable SPX orange circular thumb knob */}
            <div
              className="relative z-10 flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full bg-[#ee4d2d] text-white shadow-[0_6px_18px_rgba(238,77,45,0.48)]"
              style={{
                transform: `translateX(${knobX}px)`,
                transition: sliding ? "none" : "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            >
              <Icon name={completed ? "check" : "package"} className="text-[20px]" />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
