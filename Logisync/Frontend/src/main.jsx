import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App.jsx";
import "./index.css";

// Cleanup old mock data caches once from localStorage
if (typeof window !== "undefined") {
  try {
    const CLEANUP_KEY = "pt-mock-cleaned-v1";
    if (!localStorage.getItem(CLEANUP_KEY)) {
      localStorage.removeItem("pt-announcements");
      localStorage.removeItem("pt-notifications");
      localStorage.removeItem("pt-complaints");
      localStorage.setItem(CLEANUP_KEY, "1");
    }
  } catch {
    /* ignore */
  }
}

// Register existing Web Push & PWA Service Worker silently without requesting notification permission
if (
  typeof window !== "undefined" &&
  window.isSecureContext &&
  "serviceWorker" in navigator
) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      /* non-fatal: push settings UI handles unsupported or blocked SW states */
    });
  });
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
