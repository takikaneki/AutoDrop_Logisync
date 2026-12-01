import { useEffect, useRef, useState } from "react";
import { API_BASE_URL } from "../../api.js";
import { SPX_LOGO_DATA_URL } from "../../data/spxLogo.js";
import ContactUsModal from "./ContactUsModal.jsx";
import MobileAppLanding from "./MobileAppLanding.jsx";
import Icon from "../Icon.jsx";

// One-time scroll reveal hook: animates an element once when it enters the viewport and never repeats.
function useRevealOnce(threshold = 0.15) {
  const ref = useRef(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (revealed) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      setRevealed(true);
      return;
    }
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setRevealed(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { threshold, rootMargin: "0px 0px -40px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [revealed, threshold]);

  return [ref, revealed];
}

// One-time number count-up hook for key metrics when scrolled into view
function useCountUpOnce(target, active, duration = 900) {
  const [value, setValue] = useState(0);
  const doneRef = useRef(false);

  useEffect(() => {
    if (!active || doneRef.current) return;
    doneRef.current = true;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      setValue(target);
      return;
    }
    let frame;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(target * eased));
      if (t < 1) {
        frame = requestAnimationFrame(tick);
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, target, duration]);

  return value;
}

// LogiSync Public-Facing Website & Welcome Experience
// Combines design inspiration from:
// 1. Airship Express — Initial truck/progress loading animation, top utility + nav bar, centered hero with inline pill & 4-step tracker
// 2. Haulx PH — Editorial split image presentation, curved orange route-line motif, natural photo proportions
// 3. AP Cargo — Bold orange showcase banner, service/feature organization, and real SPX Express photo cards

const NAV_LINKS = [
  { label: "Home", href: "#home" },
  { label: "About Us", href: "#about" },
  { label: "Services", href: "#services" },
  { label: "How It Works", href: "#verification" },
  { label: "Features", href: "#features" },
];

const HERO_STEPS = [
  { icon: "package-open", label: "Parcel Registered", sub: "Seller books & uploads video", active: false },
  { icon: "shield-check", label: "Hub Verified", sub: "Coordinator checks condition", active: false },
  { icon: "qr-code", label: "In Transit (QR)", sub: "Rider scans & dispatches", active: false },
  { icon: "circle-check", label: "Delivered", sub: "Verified proof of handoff", active: true },
];

const SERVICES_CARDS = [
  {
    title: "Fleet & Road Dispatch",
    category: "DELIVERY OPERATIONS",
    description:
      "Dedicated SPX Express road transport connecting regional sorting hubs to local delivery zones with full route visibility.",
    image: "/images/spx-trucks-fleet.jpg",
    icon: "truck",
  },
  {
    title: "Hub Parcel Verification",
    category: "QUALITY ASSURANCE",
    description:
      "Every package is logged, weighed, and verified through photo and video inspection inside the sorting hub before dispatch.",
    image: "/images/spx-sorting-center.jpg",
    icon: "undo-2",
  },
  {
    title: "Last-Mile Rider Sync",
    category: "DOORSTEP HANDOFF",
    description:
      "Riders scan parcel QR codes for instant manifest assignment, smart 3-day rescheduling, and photo proof of delivery.",
    image: "/images/spx-doorstep-delivery.jpg",
    icon: "bike",
  },
];

const FEATURES_LIST = [
  {
    icon: "video",
    title: "Photo & Video Parcel Verification",
    description:
      "Sellers attach clear packaging photos and inspection videos upon booking so coordinators can verify parcel integrity before dispatch.",
  },
  {
    icon: "qr-code",
    title: "Instant QR Code Scanning",
    description:
      "Each transaction generates a unique printable QR waybill. Riders scan the code to claim deliveries and update status in real time.",
  },
  {
    icon: "calendar-check",
    title: "3-Day Reschedule & Return-to-Hub Guard",
    description:
      "Undelivered parcels automatically reschedule up to 3 days and transition to Return to Hub once the policy limit is reached.",
  },
  {
    icon: "user-check",
    title: "Automatic Customer Info Filling",
    description:
      "Returning customer names automatically populate saved delivery addresses and contact numbers to speed up seller booking.",
  },
  {
    icon: "chart-pie",
    title: "Integrated Parcel Records & Reports",
    description:
      "Generate comprehensive delivery, verification, and rider performance reports directly inside the Parcel Records view.",
  },
  {
    icon: "bell",
    title: "Role-Based Real-Time Alerts",
    description:
      "Sellers, Hub Coordinators, and Riders receive instant notifications for reschedules, failed attempts, and hub returns.",
  },
];

const VERIFICATION_STEPS = [
  {
    step: "01",
    role: "Seller Dashboard",
    title: "Register Parcel & Upload Media",
    description:
      "The seller enters receiver details (with auto-fill for repeat customers), uploads pre-shipment verification photos/videos, and prints the QR waybill.",
    image: "/images/spx-courier-box.jpg",
    badge: "Booking & QR Generation",
  },
  {
    step: "02",
    role: "Coordinator Hub",
    title: "Inspect & Approve at the Hub",
    description:
      "Hub coordinators review the seller's uploaded evidence alongside the physical parcel at the SPX Express sorting facility before clearing it for dispatch.",
    image: "/images/spx-conveyor-hub.jpg",
    badge: "Hub Quality Control",
  },
  {
    step: "03",
    role: "Rider Mobile View",
    title: "Scan QR & Coordinate Delivery",
    description:
      "Riders scan the QR code to load the parcel onto their delivery list, navigate to the recipient, and upload proof of delivery or log reschedule reasons.",
    image: "/images/spx-doorstep-delivery.jpg",
    badge: "Last-Mile Execution",
  },
];

// Airship Express–inspired Loading Screen (0% -> 100%, animated delivery truck on dashed line, "READY FOR DELIVERY")
function AirshipLoader({ progress, exiting }) {
  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-between bg-white px-6 py-8 text-slate-900 transition-all duration-500 sm:py-10 ${
        exiting ? "pointer-events-none scale-[1.02] opacity-0" : "scale-100 opacity-100"
      }`}
      role="status"
      aria-live="polite"
      aria-label="Loading LogiSync"
    >
      {/* Top Center Brand Logo */}
      <div className="flex flex-col items-center gap-1.5 pt-2">
        <div className="flex items-center gap-3">
          <img
            src={SPX_LOGO_DATA_URL}
            alt="SPX Express"
            draggable={false}
            className="h-9 w-auto object-contain sm:h-10"
          />
          <span className="h-6 w-px bg-slate-200" aria-hidden="true" />
          <span className="text-2xl font-extrabold tracking-tight text-slate-900">LogiSync</span>
        </div>
        <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-slate-400">
          Express Verification Hub
        </span>
      </div>

      {/* Center Truck + Dashed Road + Percentage + Orange Progress Bar */}
      <div className="w-full max-w-[380px] text-center sm:max-w-[420px]">
        {/* Animated Delivery Truck inspired by Airship Express */}
        <div className="relative mb-2 h-20 w-full overflow-hidden">
          <div
            className="absolute bottom-1 transition-all duration-75 ease-out"
            style={{
              left: `calc(${Math.min(Math.max(progress, 10), 90)}% - 64px)`,
            }}
          >
            {/* Clean Geometric Truck SVG (Dark Charcoal body + LogiSync Orange roof bar) */}
            <svg width="128" height="60" viewBox="0 0 128 60" fill="none" xmlns="http://www.w3.org/2000/svg">
              <rect x="6" y="8" width="74" height="36" rx="3" fill="#18181B" />
              <rect x="6" y="8" width="74" height="7" rx="2" fill="#d9482b" />
              <path d="M82 18H105L120 31V44H82V18Z" fill="#18181B" />
              <path d="M87 22H103L113 31H87V22Z" fill="#3F3F46" />
              <circle cx="30" cy="45" r="10" fill="#FFFFFF" stroke="#18181B" strokeWidth="3" />
              <path d="M25 40L35 50M35 40L25 50" stroke="#18181B" strokeWidth="2" />
              <circle cx="100" cy="45" r="10" fill="#FFFFFF" stroke="#18181B" strokeWidth="3" />
              <path d="M95 40L105 50M105 40L95 50" stroke="#18181B" strokeWidth="2" />
            </svg>
          </div>
        </div>

        {/* Dashed Road Line */}
        <div className="w-full border-b-[3px] border-dashed border-slate-800" />

        {/* Big Percentage Counter */}
        <div className="mt-5 text-4xl font-black tracking-tight text-slate-900 sm:mt-6 sm:text-6xl">
          {progress}%
        </div>

        {/* Smooth Orange Progress Line */}
        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-brand transition-all duration-75 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Spaced Subtitle */}
        <p className="mt-4 text-xs font-bold uppercase tracking-[0.22em] text-slate-500">
          Ready for Delivery
        </p>
      </div>

      {/* Bottom Client Attribution */}
      <div className="flex items-center gap-2 pb-2 opacity-80">
        <span className="text-[11px] font-semibold text-slate-400">Developed for:</span>
        <img src={SPX_LOGO_DATA_URL} alt="SPX Express" className="h-5 w-auto object-contain" />
      </div>
    </div>
  );
}

export default function WelcomeIntro({ onComplete }) {
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [loaderDone, setLoaderDone] = useState(false);
  const [leavingToSignIn, setLeavingToSignIn] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [trackingInput, setTrackingInput] = useState("");
  const [trackingLoading, setTrackingLoading] = useState(false);
  const [trackingResult, setTrackingResult] = useState(null);
  const [trackingError, setTrackingError] = useState("");
  const [heroReady, setHeroReady] = useState(false);
  const [heroStepReveal, setHeroStepReveal] = useState(-1);

  const [aboutPhotoRef, aboutPhotoShown] = useRevealOnce(0.15);
  const [aboutTextRef, aboutTextShown] = useRevealOnce(0.15);
  const [aboutMetricsRef, aboutMetricsShown] = useRevealOnce(0.2);
  const [waybillRef, waybillShown] = useRevealOnce(0.18);
  const [servicesGridRef, servicesGridShown] = useRevealOnce(0.12);
  const [workflowGridRef, workflowGridShown] = useRevealOnce(0.12);

  const pctCount = useCountUpOnce(100, aboutMetricsShown, 1300);
  const daysCount = useCountUpOnce(3, aboutMetricsShown, 1000);
  const rolesCount = useCountUpOnce(3, aboutMetricsShown, 1000);

  // Start Hero entrance right as AirshipLoader clears so none of the motion is hidden behind the loader
  useEffect(() => {
    if (!loaderDone) return;
    const readyTimer = setTimeout(() => setHeroReady(true), 80);
    const stepTimers = HERO_STEPS.map((_, idx) =>
      setTimeout(() => setHeroStepReveal(idx), 680 + idx * 320)
    );
    return () => {
      clearTimeout(readyTimer);
      stepTimers.forEach(clearTimeout);
    };
  }, [loaderDone]);

  // Short, smooth Airship Express loading animation (~1.0s total)
  useEffect(() => {
    let frame;
    const duration = 900; // ms
    const startTime = performance.now();

    const tick = (now) => {
      const elapsed = now - startTime;
      const pct = Math.min(100, Math.round((elapsed / duration) * 100));
      setLoadingProgress(pct);
      if (pct < 100) {
        frame = requestAnimationFrame(tick);
      } else {
        setTimeout(() => setLoaderDone(true), 200);
      }
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  const handleGoToSignIn = () => {
    if (leavingToSignIn) return;
    setMobileMenuOpen(false);
    setLeavingToSignIn(true);
    setTimeout(() => onComplete?.(), 350);
  };

  const scrollToSection = (e, href) => {
    e.preventDefault();
    setMobileMenuOpen(false);
    const el = document.querySelector(href);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const openContactModal = (e) => {
    if (e) e.preventDefault();
    setMobileMenuOpen(false);
    setContactModalOpen(true);
  };

  const handleTrackShipment = async (e) => {
    if (e) e.preventDefault();
    const code = String(trackingInput || "").trim().toUpperCase();
    if (!code) {
      setTrackingResult(null);
      setTrackingError("Please enter a transaction number (e.g. PH0157025998K or PH260118904512).");
      return;
    }
    setTrackingLoading(true);
    setTrackingError("");
    setTrackingResult(null);
    try {
      const res = await fetch(`${API_BASE_URL}/parcels/track/${encodeURIComponent(code)}`, {
        method: "GET",
        headers: { Accept: "application/json" },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.tracking) {
        setTrackingError(data?.message || `No shipment found for "${code}".`);
      } else {
        setTrackingResult(data.tracking);
      }
    } catch {
      setTrackingError("Unable to reach the tracking server. Please check your connection and try again.");
    } finally {
      setTrackingLoading(false);
    }
  };

  return (
    <div
      className={`max-[820px]:h-[100dvh] max-[820px]:max-h-[100dvh] max-[820px]:overflow-hidden min-[821px]:min-h-[100dvh] w-full overflow-x-clip bg-white text-slate-900 transition-opacity duration-300 ${
        leavingToSignIn ? "opacity-0" : "opacity-100"
      }`}
    >
      {/* 1. INITIAL LOADING ANIMATION (Desktop only — mobile lands instantly on native app screen) */}
      {!loaderDone && (
        <div className="hidden min-[821px]:block">
          <AirshipLoader progress={loadingProgress} exiting={loadingProgress >= 100} />
        </div>
      )}

      {/* MOBILE APP LANDING VIEW (<= 820px): Non-scrollable 100dvh native-app welcome screen */}
      <div className="min-[821px]:hidden">
        <MobileAppLanding
          visible
          onSignIn={handleGoToSignIn}
          onContact={openContactModal}
        />
      </div>

      {/* DESKTOP WEBSITE VIEW (>= 821px): Full editorial welcome page preserved */}
      <div className="hidden min-[821px]:block">
      {/* 2. TOP UTILITY BAR + STICKY NAVIGATION BAR */}
      <div
        className={`bg-slate-950 px-4 py-2 text-[11px] font-medium text-slate-300 transition-opacity duration-300 sm:px-8 ${
          loaderDone ? "visible opacity-100" : "pointer-events-none invisible opacity-0"
        }`}
      >
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 sm:gap-6">
            <a
              href="tel:09240461086"
              className="inline-flex items-center gap-1.5 transition hover:text-white"
            >
              <Icon name="phone" className="text-[10px] text-brand" />
              <span>09240461086</span>
            </a>
            <a
              href="mailto:logisync.autodrop@gmail.com"
              className="inline-flex items-center gap-1.5 transition hover:text-white"
            >
              <Icon name="mail" className="text-[10px] text-brand" />
              <span className="truncate">logisync.autodrop@gmail.com</span>
            </a>
          </div>
          <div className="hidden items-center gap-4 sm:flex">
            <span className="inline-flex items-center gap-1.5 text-slate-200">
              <span className="h-2 w-2 rounded-full bg-brand" />
              <span>Cavite State University • SPX Express Partner Hub</span>
            </span>
          </div>
        </div>
      </div>

      <header
        className={`sticky top-0 z-50 border-b border-slate-100 bg-white/95 backdrop-blur-md transition-opacity duration-300 ${
          loaderDone ? "visible opacity-100" : "pointer-events-none invisible opacity-0"
        }`}
      >
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3.5 py-3 sm:px-8 sm:py-3.5">
          {/* Brand Logo */}
          <a
            href="#home"
            onClick={(e) => scrollToSection(e, "#home")}
            className="flex shrink-0 items-center gap-2 sm:gap-3 focus:outline-none"
          >
            <img
              src={SPX_LOGO_DATA_URL}
              alt="SPX Express"
              draggable={false}
              className="h-7 w-auto shrink-0 object-contain sm:h-9"
            />
            <span className="h-5 w-px shrink-0 bg-slate-200 sm:h-6" aria-hidden="true" />
            <div className="shrink-0 leading-none">
              <span className="block whitespace-nowrap text-base font-extrabold tracking-tight text-slate-900 sm:text-xl">
                LogiSync
              </span>
              <span className="block whitespace-nowrap text-[8.5px] font-bold uppercase tracking-widest text-brand sm:text-[10px]">
                Verify &amp; Deliver
              </span>
            </div>
          </a>

          {/* Desktop Navigation Links */}
          <nav className="hidden items-center gap-6 lg:flex" aria-label="Main Navigation">
            {NAV_LINKS.map((link) => (
              <a
                key={link.label}
                href={link.href}
                onClick={(e) => scrollToSection(e, link.href)}
                className="text-sm font-semibold text-slate-600 transition-colors hover:text-brand"
              >
                {link.label}
              </a>
            ))}
          </nav>

          {/* Right CTA Buttons (Desktop & Tablet) */}
          <div className="hidden items-center gap-2.5 sm:flex">
            <button
              type="button"
              onClick={openContactModal}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-brand hover:text-brand"
            >
              <Icon name="headset" className="text-[12px] text-brand" />
              <span>Contact Us</span>
            </button>
            <button
              type="button"
              onClick={handleGoToSignIn}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand active:scale-[0.98]"
            >
              <span>Let&apos;s Get Started</span>
              <Icon name="arrow-right" className="text-[11px]" />
            </button>
          </div>

          {/* Mobile Actions & Menu Toggle */}
          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={handleGoToSignIn}
              className="rounded-lg bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-sm sm:hidden"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle Menu"
              aria-expanded={mobileMenuOpen}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              <Icon name={mobileMenuOpen ? "x" : "menu"} className="text-base" />
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Menu */}
        {mobileMenuOpen && (
          <div className="border-t border-slate-100 bg-white px-4 py-4 shadow-xl lg:hidden">
            <nav className="flex flex-col gap-1.5">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  onClick={(e) => scrollToSection(e, link.href)}
                  className="flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-orange-50 hover:text-brand"
                >
                  <span>{link.label}</span>
                  <Icon name="chevron-right" className="text-[10px] text-slate-300" />
                </a>
              ))}
              <button
                type="button"
                onClick={openContactModal}
                className="flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-semibold text-slate-700 hover:bg-orange-50 hover:text-brand"
              >
                <span className="inline-flex items-center gap-2">
                  <Icon name="headset" className="text-brand" />
                  <span>Contact Us</span>
                </span>
                <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-brand">
                  Pop-up
                </span>
              </button>
              <div className="mt-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleGoToSignIn}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand py-3 text-sm font-extrabold text-white shadow-md shadow-orange-500/20"
                >
                  <span>Let&apos;s Get Started</span>
                  <Icon name="arrow-right" className="text-xs" />
                </button>
              </div>
            </nav>
          </div>
        )}
      </header>

      {/* 3. HERO / WELCOME SECTION (Inspired by Airship Express) */}
      <section id="home" className="relative overflow-hidden bg-white pt-8 pb-14 sm:pt-16 sm:pb-24">
        {/* Soft warm ambient glows in corners */}
        <div
          className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-orange-500/10 blur-3xl sm:h-96 sm:w-96"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute right-0 bottom-0 h-80 w-80 rounded-full bg-orange-400/10 blur-3xl sm:h-96 sm:w-96"
          aria-hidden="true"
        />

        {/* Floating Decorative UI Card - Left (Desktop XL) */}
        <div
          className={`pointer-events-none absolute top-14 left-6 hidden w-52 rounded-2xl border border-slate-100 bg-white p-4 shadow-[0_20px_50px_rgba(15,23,42,0.08)] transition-all duration-[1200ms] ease-[cubic-bezier(0.16,1,0.3,1)] xl:block ${
            heroReady
              ? "translate-x-0 translate-y-0 -rotate-3 scale-100 opacity-100"
              : "-translate-x-16 translate-y-8 -rotate-6 scale-95 opacity-0"
          }`}
          style={{ transitionDelay: "480ms" }}
          aria-hidden="true"
        >
          <div className="mb-3 flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
          </div>
          <div className="mb-2 h-2.5 w-28 rounded-full bg-slate-100" />
          <div className="mb-3.5 h-2 w-20 rounded-full bg-slate-100" />
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand px-3 py-1 text-[11px] font-bold text-white shadow-sm">
              <Icon name="video" className="text-[9px]" />
              Picked Up &amp; Verified
            </span>
            <Icon name="navigation" className="rotate-90 text-xs text-brand" />
          </div>
        </div>

        {/* Floating Decorative UI Card - Bottom Right (Desktop XL) */}
        <div
          className={`pointer-events-none absolute right-8 bottom-12 hidden w-56 rounded-2xl border border-slate-100 bg-white p-4 shadow-[0_20px_50px_rgba(15,23,42,0.08)] transition-all duration-[1200ms] ease-[cubic-bezier(0.16,1,0.3,1)] xl:block ${
            heroReady
              ? "translate-x-0 translate-y-0 rotate-2 scale-100 opacity-100"
              : "translate-x-16 translate-y-8 rotate-6 scale-95 opacity-0"
          }`}
          style={{ transitionDelay: "620ms" }}
          aria-hidden="true"
        >
          <div className="mb-2.5 flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
          </div>
          <div className="mb-3 flex items-center justify-between rounded-xl bg-orange-50 px-3 py-2">
            <span className="text-xs font-bold text-brand">QR Sync Active</span>
            <span className="flex h-5 w-9 items-center justify-end rounded-full bg-brand p-0.5">
              <span className="h-4 w-4 rounded-full bg-white" />
            </span>
          </div>
          <div className="h-2 w-32 rounded-full bg-slate-100" />
        </div>

        <div className="relative z-10 mx-auto max-w-5xl px-4 text-center sm:px-8">
          {/* Top Pill Tag */}
          <div
            className={`inline-flex max-w-full items-center gap-2 rounded-full border border-slate-200/80 bg-white px-3.5 py-1.5 text-[11px] font-semibold text-slate-600 shadow-sm transition-all duration-[900ms] ease-[cubic-bezier(0.16,1,0.3,1)] sm:px-4 sm:text-xs ${
              heroReady ? "translate-y-0 scale-100 opacity-100" : "translate-y-5 scale-95 opacity-0"
            }`}
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-brand" />
            <span className="truncate">For online sellers, hub coordinators &amp; SPX Express riders</span>
          </div>

          {/* Main Airship Express–Style Headline with Inline Pill */}
          <h1
            className={`mt-5 text-3xl font-black leading-[1.16] tracking-tight text-slate-900 transition-all duration-[1100ms] ease-[cubic-bezier(0.16,1,0.3,1)] sm:mt-6 sm:text-5xl lg:text-6xl ${
              heroReady ? "translate-y-0 scale-100 opacity-100" : "translate-y-8 scale-[0.96] opacity-0"
            }`}
            style={{ transitionDelay: "140ms" }}
          >
            <span>We Verify &amp; Deliver </span>
            <span
              className={`mx-1 inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-1.5 text-xl font-extrabold text-white shadow-lg shadow-orange-500/25 transition-all duration-[900ms] ease-[cubic-bezier(0.34,1.56,0.64,1)] sm:mx-1.5 sm:gap-2 sm:px-6 sm:py-2 sm:text-3xl lg:text-4xl ${
                heroReady ? "-translate-y-0.5 scale-100 opacity-100 sm:-translate-y-1" : "translate-y-3 scale-75 opacity-0"
              }`}
              style={{ transitionDelay: "360ms" }}
            >
              <Icon name="clock" className="text-base sm:text-2xl lg:text-3xl" />
              <span>On-Time</span>
            </span>
            <span className="mt-1.5 block">Every Single Parcel</span>
          </h1>

          {/* Supporting Description */}
          <p
            className={`mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-500 transition-all duration-[1000ms] ease-[cubic-bezier(0.16,1,0.3,1)] sm:mt-6 sm:text-lg ${
              heroReady ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"
            }`}
            style={{ transitionDelay: "300ms" }}
          >
            LogiSync gets your parcels where they need to go quickly and securely—combining pre-dispatch video
            verification, QR code scanning, and real-time rider coordination every step of the way.
          </p>

          {/* Hero CTA Buttons (Full-width stacked on small mobile, side-by-side on sm+) */}
          <div
            className={`mt-7 flex flex-col items-stretch justify-center gap-3 transition-all duration-[1000ms] ease-[cubic-bezier(0.16,1,0.3,1)] sm:mt-8 sm:flex-row sm:items-center sm:gap-4 ${
              heroReady ? "translate-y-0 scale-100 opacity-100" : "translate-y-6 scale-95 opacity-0"
            }`}
            style={{ transitionDelay: "460ms" }}
          >
            <button
              type="button"
              onClick={handleGoToSignIn}
              className="group inline-flex items-center justify-center gap-2.5 rounded-lg bg-brand px-7 py-3.5 text-sm font-bold text-white shadow-lg shadow-orange-500/25 transition-all duration-300 hover:-translate-y-0.5 hover:bg-brand-dark hover:shadow-xl hover:shadow-orange-500/30 active:scale-[0.98] sm:py-4 sm:text-base"
            >
              <span>Let&apos;s Get Started</span>
              <Icon name="arrow-right" className="text-xs transition-transform duration-300 group-hover:translate-x-1" />
            </button>
            <a
              href="#verification"
              onClick={(e) => scrollToSection(e, "#verification")}
              className="inline-flex items-center justify-center gap-2.5 rounded-lg border border-slate-200 bg-white px-6 py-3.5 text-sm font-semibold text-slate-800 shadow-sm transition-all duration-300 hover:-translate-y-0.5 hover:border-brand hover:text-brand sm:py-4 sm:text-base"
            >
              <Icon name="map-pin" className="text-brand" />
              <span>How LogiSync Works</span>
            </a>
          </div>

          {/* 4-Step Horizontal Connected Tracker Card */}
          <div
            className={`mx-auto mt-10 max-w-3xl rounded-3xl border border-slate-100 bg-white p-5 shadow-[0_20px_60px_rgba(15,23,42,0.07)] transition-all duration-[1100ms] ease-[cubic-bezier(0.16,1,0.3,1)] sm:mt-12 sm:px-10 sm:py-7 ${
              heroReady ? "translate-y-0 scale-100 opacity-100" : "translate-y-10 scale-[0.97] opacity-0"
            }`}
            style={{ transitionDelay: "560ms" }}
          >
            <div className="grid grid-cols-2 gap-5 sm:grid-cols-4 sm:gap-4">
              {HERO_STEPS.map((s, idx) => {
                const stepVisible = heroStepReveal >= idx;
                return (
                  <div
                    key={s.label}
                    className={`relative flex flex-col items-center text-center transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                      stepVisible ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0"
                    }`}
                  >
                    {idx < HERO_STEPS.length - 1 && (
                      <div
                        className="pointer-events-none absolute top-6 left-[62%] hidden h-[2.5px] w-[76%] overflow-hidden rounded-full bg-slate-200 sm:block"
                        aria-hidden="true"
                      >
                        <div
                          className={`h-full origin-left bg-[#d9482b] transition-transform duration-700 ease-out ${
                            heroStepReveal > idx ? "scale-x-100" : "scale-x-0"
                          }`}
                        />
                      </div>
                    )}
                    <div
                      className={`relative z-10 flex h-11 w-11 items-center justify-center rounded-full text-sm shadow-md transition-all duration-500 ease-[cubic-bezier(0.34,1.56,0.64,1)] sm:h-12 sm:w-12 sm:text-base ${
                        s.active
                          ? "bg-brand text-white ring-4 ring-orange-100"
                          : "bg-slate-900 text-white"
                      } ${stepVisible ? "scale-100" : "scale-50"}`}
                    >
                      <Icon name={s.icon} />
                    </div>
                    <span className="mt-2.5 text-xs font-extrabold text-slate-900 sm:mt-3 sm:text-sm">
                      {s.label}
                    </span>
                    <span className="mt-0.5 text-[11px] leading-tight text-slate-400">{s.sub}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 4. IMAGE PRESENTATION & ABOUT SECTION (Inspired by Haulx PH) */}
      <section id="about" className="relative overflow-hidden bg-[#f8fafc] py-14 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-8">
          {/* Row 1: Haulx PH Asymmetric Split */}
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-14">
            <div
              ref={aboutPhotoRef}
              className={`lg:col-span-6 transition-all duration-[1100ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
                aboutPhotoShown ? "translate-x-0 scale-100 opacity-100" : "-translate-x-12 scale-[0.96] opacity-0"
              }`}
            >
              <div className="relative overflow-hidden rounded-xl bg-slate-900 shadow-xl">
                <img
                  src="/images/spx-truck-road.jpg"
                  alt="SPX Express delivery truck on the road"
                  className={`aspect-[4/3] w-full object-cover object-center transition-transform duration-[1300ms] ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-[1.03] ${
                    aboutPhotoShown ? "scale-100" : "scale-110"
                  }`}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent" />
                <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between gap-2 text-white sm:bottom-5 sm:left-5 sm:right-5">
                  <div>
                    <span className="inline-block rounded-full bg-brand px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider">
                      SPX Express Fleet
                    </span>
                    <p className="mt-1 text-base font-extrabold sm:text-lg">Verified Hub-to-Door Logistics</p>
                  </div>
                  <img
                    src={SPX_LOGO_DATA_URL}
                    alt="SPX Express"
                    className="h-7 w-auto shrink-0 object-contain sm:h-8"
                  />
                </div>
              </div>
            </div>

            <div
              ref={aboutTextRef}
              className={`lg:col-span-6 transition-all duration-[1100ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
                aboutTextShown ? "translate-x-0 opacity-100" : "translate-x-12 opacity-0"
              }`}
              style={{ transitionDelay: "160ms" }}
            >
              <div className="mb-3 flex items-center gap-3">
                <span className="h-1 w-10 rounded-full bg-brand sm:w-12" />
                <span className="text-[11px] font-black uppercase tracking-[0.2em] text-slate-500 sm:text-xs">
                  Who We Are • About LogiSync
                </span>
              </div>

              <div className="relative border-l-4 border-brand pl-4 sm:pl-5">
                <h2 className="text-2xl font-black uppercase leading-tight tracking-tight text-slate-900 sm:text-4xl lg:text-5xl">
                  Moving Parcels{" "}
                  <span className="block text-brand">Forward With Trust</span>
                </h2>
              </div>

              <p className="mt-5 text-sm leading-relaxed text-slate-600 sm:mt-6 sm:text-base">
                LogiSync is a dedicated parcel verification and delivery coordination platform developed for{" "}
                <strong className="font-bold text-slate-900">SPX Express</strong> operations. We bridge the gap
                between online sellers, warehouse coordinators, and delivery riders to eliminate unverified
                shipments and misrouted packages.
              </p>

              <p className="mt-3.5 text-sm leading-relaxed text-slate-600 sm:mt-4 sm:text-base">
                By combining mandatory photo and video verification at booking with QR-based dispatch and a strict
                three-day rescheduling policy, LogiSync ensures accountability at every handoff—from the seller&apos;s
                packing table to the customer&apos;s doorstep.
              </p>

              {/* Key Metrics */}
              <div
                ref={aboutMetricsRef}
                className={`mt-6 grid grid-cols-3 gap-2 rounded-2xl border border-slate-200/80 bg-white p-4 text-center shadow-sm transition-all duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] sm:mt-8 sm:gap-4 sm:p-5 sm:text-left ${
                  aboutMetricsShown ? "translate-y-0 scale-100 opacity-100" : "translate-y-6 scale-[0.97] opacity-0"
                }`}
              >
                <div>
                  <div className="text-xl font-black text-brand sm:text-3xl">{pctCount}%</div>
                  <div className="mt-0.5 text-[11px] font-bold text-slate-500 sm:text-xs">QR &amp; Video Verified</div>
                </div>
                <div className="border-x border-slate-100 px-2 sm:px-4">
                  <div className="text-xl font-black text-slate-900 sm:text-3xl">{daysCount}-Day</div>
                  <div className="mt-0.5 text-[11px] font-bold text-slate-500 sm:text-xs">Reschedule Limit</div>
                </div>
                <div>
                  <div className="text-xl font-black text-brand sm:text-3xl">{rolesCount} Roles</div>
                  <div className="mt-0.5 text-[11px] font-bold text-slate-500 sm:text-xs">Seller • Hub • Rider</div>
                </div>
              </div>
            </div>
          </div>

          {/* Row 2: Haulx PH Second Editorial Block */}
          <div className="mt-14 grid grid-cols-1 items-center gap-8 lg:mt-24 lg:grid-cols-12 lg:gap-14">
            <div className="order-2 lg:order-1 lg:col-span-6">
              <div className="mb-2 flex items-center gap-2">
                <span className="h-2 w-6 rounded-sm bg-brand" />
                <span className="text-xs font-extrabold uppercase tracking-widest text-slate-500">
                  Why Choose LogiSync
                </span>
              </div>
              <h3 className="text-2xl font-black uppercase leading-tight tracking-tight text-brand sm:text-4xl">
                A Guiding Beacon
                <span className="block text-slate-900">A Smarter Way to Deliver</span>
              </h3>
              <p className="mt-3.5 text-sm leading-relaxed text-slate-600 sm:mt-4 sm:text-base">
                Traditional parcel handoffs suffer from missing waybills, disputed package damage, and untracked
                delivery attempts. LogiSync replaces manual guesswork with a unified digital chain of custody.
              </p>

              <ul className="mt-5 space-y-3 text-sm font-medium text-slate-700 sm:mt-6">
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand text-[10px] text-white">
                    <Icon name="check" />
                  </span>
                  <span>
                    <strong className="font-bold text-slate-900">Pre-Dispatch Evidence:</strong> High-resolution
                    packaging photos and video inspection protect both sellers and riders.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand text-[10px] text-white">
                    <Icon name="check" />
                  </span>
                  <span>
                    <strong className="font-bold text-slate-900">Automated Return-to-Hub Protection:</strong> Parcels
                    undelivered after 3 rescheduled days automatically route back to the hub and alert the coordinator.
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand text-[10px] text-white">
                    <Icon name="check" />
                  </span>
                  <span>
                    <strong className="font-bold text-slate-900">One-Click Parcel Reports:</strong> Export and review
                    complete parcel records and delivery analytics in one place.
                  </span>
                </li>
              </ul>
            </div>

            <div className="order-1 lg:order-2 lg:col-span-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="overflow-hidden rounded-xl shadow-md">
                  <img
                    src="/images/spx-sorting-center.jpg"
                    alt="SPX Express automated sorting center"
                    className="h-52 w-full object-cover sm:h-64"
                  />
                </div>
                <div className="overflow-hidden rounded-xl shadow-md sm:translate-y-6">
                  <img
                    src="/images/spx-riders-moto.jpg"
                    alt="SPX Express motorcycle riders coordinating deliveries"
                    className="h-52 w-full object-cover sm:h-64"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. BOLD SHOPEE ORANGE SHOWCASE & SERVICES SECTION */}
      <section
        id="services"
        className="relative overflow-hidden bg-[#d9482b] py-14 text-white sm:py-20"
      >
        <div className="mx-auto max-w-7xl px-4 text-center sm:px-8">
          <h2 className="text-3xl font-black leading-tight tracking-tight text-white sm:text-5xl">
            Delivering all kinds
            <span className="block">of logistics possibilities</span>
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm font-medium text-white/90 sm:text-base">
            We provide an end-to-end suite of verification, QR tracking, and delivery coordination tools tailored for
            SPX Express operations.
          </p>

          {/* 3 Checkmark Highlights */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3 text-xs font-bold text-white sm:mt-6 sm:gap-8 sm:text-sm">
            <span className="inline-flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-[10px] text-[#d9482b]">
                <Icon name="check" />
              </span>
              Hassle-free seller booking
            </span>
            <span className="hidden h-4 w-px bg-white/30 sm:inline-block" />
            <span className="inline-flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-[10px] text-[#d9482b]">
                <Icon name="check" />
              </span>
              Video &amp; QR verification
            </span>
            <span className="hidden h-4 w-px bg-white/30 sm:inline-block" />
            <span className="inline-flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-[10px] text-[#d9482b]">
                <Icon name="check" />
              </span>
              Real-time rider coordination
            </span>
          </div>

          {/* Live Shipment Tracking Box */}
          <div
            ref={waybillRef}
            className={`mx-auto mt-7 max-w-2xl rounded-3xl bg-white p-4 text-left text-slate-900 shadow-2xl transition-all duration-[1000ms] ease-[cubic-bezier(0.16,1,0.3,1)] sm:mt-8 sm:p-6 ${
              waybillShown ? "translate-y-0 scale-100 opacity-100" : "translate-y-10 scale-[0.96] opacity-0"
            }`}
          >
            <form onSubmit={handleTrackShipment} className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex flex-1 items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 focus-within:border-brand focus-within:bg-white focus-within:ring-4 focus-within:ring-brand/15">
                <Icon name="barcode" className="text-lg text-brand" />
                <input
                  type="text"
                  value={trackingInput}
                  onChange={(e) => {
                    setTrackingInput(e.target.value.toUpperCase());
                    if (trackingError) setTrackingError("");
                    if (trackingResult) setTrackingResult(null);
                  }}
                  placeholder="e.g. PH0157025998K or PH260118904512"
                  aria-label="Transaction number"
                  className="min-w-0 flex-1 bg-transparent text-sm font-semibold uppercase tracking-wide text-slate-800 outline-none placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400"
                />
              </div>
              <button
                type="submit"
                disabled={trackingLoading}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-[#d9482b] px-6 py-3.5 text-sm font-extrabold text-white shadow-md transition hover:bg-[#bf3a20] disabled:cursor-not-allowed disabled:opacity-65"
              >
                {trackingLoading ? (
                  <>
                    <Icon name="loader-2" className="animate-spin" />
                    <span>Tracking...</span>
                  </>
                ) : (
                  <>
                    <span>Track Shipment</span>
                    <Icon name="package-open" />
                  </>
                )}
              </button>
            </form>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <Icon name="info" className="shrink-0 text-brand" />
                <span>
                  Enter your SPX / LogiSync transaction number (<strong className="font-semibold text-slate-700">PH</strong> + 10–12 digits, with or without trailing uppercase letter).
                </span>
              </span>
            </div>

            {trackingError && (
              <div
                role="alert"
                className="mt-3 flex animate-popup items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700"
              >
                <Icon name="circle-alert" className="shrink-0 text-sm text-red-500" />
                <span>{trackingError}</span>
              </div>
            )}

            {trackingResult && (() => {
              const toneStyles = {
                emerald: "border-emerald-200 bg-emerald-50/90 text-emerald-800",
                blue: "border-blue-200 bg-blue-50/90 text-blue-800",
                amber: "border-amber-200 bg-amber-50/90 text-amber-800",
                red: "border-red-200 bg-red-50/90 text-red-800",
                slate: "border-slate-200 bg-slate-50 text-slate-800",
              }[trackingResult.tone] || "border-slate-200 bg-slate-50 text-slate-800";

              const updatedText = trackingResult.updatedAt
                ? new Date(trackingResult.updatedAt).toLocaleString("en-PH", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })
                : null;

              return (
                <div
                  role="status"
                  className={`mt-3 flex animate-popup flex-col gap-1 rounded-2xl border px-4 py-3 sm:flex-row sm:items-center sm:justify-between ${toneStyles}`}
                >
                  <div className="flex items-start gap-2.5">
                    <Icon name={trackingResult.icon || "circle-check"} className="mt-0.5 shrink-0 text-base" />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-black tracking-wide uppercase">
                          {trackingResult.transactionNumber}
                        </span>
                        <span className="text-xs opacity-50">•</span>
                        <span className="text-sm font-extrabold">{trackingResult.statusLabel}</span>
                      </div>
                      <p className="mt-0.5 text-xs font-medium opacity-85">{trackingResult.detail}</p>
                    </div>
                  </div>
                  {updatedText && (
                    <span className="shrink-0 text-[11px] font-semibold opacity-75">
                      Updated {updatedText}
                    </span>
                  )}
                </div>
              );
            })()}
          </div>

          {/* 3 Large SPX Express Service Photo Cards */}
          <div ref={servicesGridRef} className="mt-10 grid grid-cols-1 gap-6 text-left sm:mt-12 md:grid-cols-3">
            {SERVICES_CARDS.map((card, idx) => (
              <div
                key={card.title}
                onClick={handleGoToSignIn}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleGoToSignIn();
                  }
                }}
                style={{ transitionDelay: `${idx * 220}ms` }}
                className={`group flex cursor-pointer flex-col overflow-hidden rounded-3xl bg-white text-slate-900 shadow-xl transition-all duration-[1000ms] ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-2 hover:shadow-2xl ${
                  servicesGridShown ? "translate-y-0 scale-100 opacity-100" : "translate-y-12 scale-[0.94] opacity-0"
                }`}
              >
                <div className="relative h-52 w-full overflow-hidden bg-slate-900 sm:h-56">
                  <img
                    src={card.image}
                    alt={card.title}
                    style={{ transitionDelay: `${idx * 220}ms` }}
                    className={`h-full w-full object-cover object-center transition-transform duration-[1200ms] ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-105 ${
                      servicesGridShown ? "scale-100" : "scale-110"
                    }`}
                  />
                  <span className="absolute top-4 left-4 inline-flex items-center gap-1.5 rounded-full bg-slate-950/80 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-white backdrop-blur-sm">
                    <Icon name={card.icon} className="text-brand" />
                    {card.category}
                  </span>
                </div>
                <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
                  <div>
                    <h3 className="text-lg font-extrabold text-slate-900">{card.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">{card.description}</p>
                  </div>
                  <div className="mt-4 flex items-center justify-between pt-2">
                    <span className="text-xs font-bold text-slate-400 transition-colors group-hover:text-brand">
                      Explore portal
                    </span>
                    <span className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition-all duration-300 group-hover:border-brand group-hover:bg-brand group-hover:text-white">
                      <Icon name="arrow-right" className="-rotate-45 text-xs transition-transform duration-300 group-hover:rotate-0" />
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. PARCEL VERIFICATION & DELIVERY COORDINATION WORKFLOW (How LogiSync Works) */}
      <section id="verification" className="bg-white py-14 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-8">
          <div className="text-center">
            <span className="inline-block rounded-full bg-orange-50 px-4 py-1.5 text-xs font-extrabold uppercase tracking-widest text-brand">
              End-to-End Workflow
            </span>
            <h2 className="mt-3 text-2xl font-black tracking-tight text-slate-900 sm:text-4xl">
              How Parcel Verification &amp; Coordination Works
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-sm text-slate-500 sm:text-base">
              Three connected dashboards keep every SPX Express parcel verified, scanned, and monitored from booking to
              final doorstep proof.
            </p>
          </div>

          <div ref={workflowGridRef} className="relative mt-10 grid grid-cols-1 gap-6 sm:mt-12 sm:gap-8 lg:grid-cols-3">
            {/* One-time animated route line behind the 3 workflow cards on desktop */}
            <div
              className="pointer-events-none absolute top-26 right-[16%] left-[16%] hidden h-[3px] overflow-hidden rounded-full bg-slate-100 lg:block"
              aria-hidden="true"
            >
              <div
                className={`h-full origin-left bg-[#d9482b] transition-transform duration-[1400ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  workflowGridShown ? "scale-x-100" : "scale-x-0"
                }`}
              />
            </div>

            {VERIFICATION_STEPS.map((item, idx) => (
              <div
                key={item.step}
                style={{ transitionDelay: `${idx * 220}ms` }}
                className={`relative z-10 flex flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-[#f8fafc] shadow-sm transition-all duration-[1000ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
                  workflowGridShown ? "translate-y-0 scale-100 opacity-100" : "translate-y-12 scale-[0.94] opacity-0"
                }`}
              >
                <div className="relative h-52 w-full overflow-hidden bg-slate-900">
                  <img
                    src={item.image}
                    alt={item.title}
                    style={{ transitionDelay: `${idx * 220}ms` }}
                    className={`h-full w-full object-cover object-center transition-transform duration-[1200ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
                      workflowGridShown ? "scale-100" : "scale-110"
                    }`}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent" />
                  <span
                    style={{ transitionDelay: `${idx * 220 + 260}ms` }}
                    className={`absolute top-4 left-4 flex h-10 w-10 items-center justify-center rounded-2xl bg-brand text-sm font-black text-white shadow-md transition-transform duration-700 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
                      workflowGridShown ? "scale-100" : "scale-50"
                    }`}
                  >
                    {item.step}
                  </span>
                  <span className="absolute bottom-3 left-4 rounded-full bg-white/95 px-3 py-1 text-[11px] font-extrabold text-slate-900">
                    {item.badge}
                  </span>
                </div>
                <div className="flex flex-1 flex-col justify-between p-5 sm:p-6">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-brand">{item.role}</div>
                    <h3 className="mt-1 text-lg font-extrabold text-slate-900 sm:text-xl">{item.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.description}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 7. PLATFORM FEATURES GRID */}
      <section id="features" className="bg-[#f8fafc] py-14 sm:py-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-8">
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <span className="text-xs font-extrabold uppercase tracking-widest text-brand">
                Core Capabilities
              </span>
              <h2 className="mt-2 text-2xl font-black tracking-tight text-slate-900 sm:text-4xl">
                Built for Modern Parcel Operations
              </h2>
            </div>
            <button
              type="button"
              onClick={handleGoToSignIn}
              className="inline-flex items-center gap-2 rounded-lg bg-brand px-5 py-2.5 text-xs font-bold text-white shadow-sm shadow-orange-500/20 transition hover:bg-brand-dark"
            >
              <span>Access Platform</span>
              <Icon name="arrow-right" />
            </button>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 sm:mt-10 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
            {FEATURES_LIST.map((feat) => (
              <div
                key={feat.title}
                className="rounded-3xl border border-slate-200/70 bg-white p-5 shadow-sm sm:p-6"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-50 text-xl text-brand">
                  <Icon name={feat.icon} />
                </span>
                <h3 className="mt-4 text-base font-extrabold text-slate-900 sm:mt-5 sm:text-lg">{feat.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{feat.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 8. FOOTER SECTION */}
      <footer className="hidden bg-slate-950 text-white lg:block">
        {/* Top CTA Banner inside Footer */}
        <div className="border-b border-white/10">
          <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-6 px-4 py-10 text-center sm:px-8 sm:py-12 lg:flex-row lg:text-left">
            <div>
              <h2 className="text-2xl font-black tracking-tight text-white sm:text-3xl">
                Ready to manage your parcels with LogiSync?
              </h2>
              <p className="mt-1.5 text-sm text-slate-400">
                Sign in with your Seller, Coordinator, or Rider account to start verifying and delivering.
              </p>
            </div>
            <button
              type="button"
              onClick={handleGoToSignIn}
              className="inline-flex w-full shrink-0 items-center justify-center gap-2.5 rounded-full bg-brand px-8 py-4 text-base font-extrabold text-white shadow-lg shadow-orange-500/25 transition hover:bg-brand-dark active:scale-[0.98] sm:w-auto"
            >
              <span>Let&apos;s Get Started</span>
              <Icon name="arrow-right" className="text-sm" />
            </button>
          </div>
        </div>

        {/* Footer Links & Info */}
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-8 sm:py-12">
          <div className="grid grid-cols-1 gap-8 md:grid-cols-4">
            {/* Col 1: Brand + SPX Client Badge */}
            <div className="md:col-span-2">
              <div className="flex items-center gap-3">
                <img
                  src={SPX_LOGO_DATA_URL}
                  alt="SPX Express"
                  draggable={false}
                  className="h-8 w-auto object-contain"
                />
                <span className="h-6 w-px bg-white/15" aria-hidden="true" />
                <span className="text-xl font-extrabold tracking-tight text-white">LogiSync</span>
              </div>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-400">
                Parcel Verification and Delivery Coordination System designed to streamline pre-dispatch quality
                checks, QR waybill scanning, and last-mile delivery tracking.
              </p>
              <div className="mt-5 inline-flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5">
                <span className="text-xs font-semibold text-slate-300">Developed for:</span>
                <img
                  src={SPX_LOGO_DATA_URL}
                  alt="SPX Express"
                  className="h-6 w-auto object-contain"
                />
              </div>
            </div>

            {/* Col 2: Quick Navigation (Desktop only) */}
            <div className="hidden md:block">
              <h3 className="text-xs font-extrabold uppercase tracking-widest text-brand">Quick Links</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-slate-400">
                {NAV_LINKS.map((link) => (
                  <li key={link.label}>
                    <a
                      href={link.href}
                      onClick={(e) => scrollToSection(e, link.href)}
                      className="transition hover:text-white"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
                <li>
                  <button
                    type="button"
                    onClick={openContactModal}
                    className="transition hover:text-white"
                  >
                    Contact Us
                  </button>
                </li>
              </ul>
            </div>

            {/* Col 3: Contact Details */}
            <div>
              <h3 className="text-xs font-extrabold uppercase tracking-widest text-brand">Contact Us</h3>
              <ul className="mt-4 space-y-3 text-sm text-slate-400">
                <li className="flex items-start gap-2.5">
                  <Icon name="map-pin" className="mt-1 text-brand" />
                  <span>Cavite State University, Cavite</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Icon name="phone" className="text-brand" />
                  <a href="tel:09240461086" className="transition hover:text-white">
                    09240461086
                  </a>
                </li>
                <li className="flex items-center gap-2.5">
                  <Icon name="mail" className="text-brand" />
                  <a href="mailto:logisync.autodrop@gmail.com" className="break-all transition hover:text-white">
                    logisync.autodrop@gmail.com
                  </a>
                </li>
                <li className="flex items-center gap-2.5">
                  <Icon name="clock" className="text-brand" />
                  <span>Mon–Sat, 8:00 AM – 6:00 PM</span>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 border-t border-white/10 pt-6 text-center text-xs text-slate-500">
            © 2026 AutoDrop LogiSync. All rights reserved.
          </div>
        </div>
      </footer>
      </div>

      {/* Contact Us Pop-up Modal */}
      <ContactUsModal open={contactModalOpen} onClose={() => setContactModalOpen(false)} />
    </div>
  );
}
