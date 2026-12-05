import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Download, X } from "lucide-react";

export default function PwaInstallBar() {
  const location = useLocation();
  const dashboardOpen = location.pathname === "/dashboard";
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem("clearline_pwa_dismissed") === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const handler = (e) => {
      let wasDismissed = false;
      try {
        wasDismissed = sessionStorage.getItem("clearline_pwa_dismissed") === "1";
      } catch {
        // If storage is unavailable, keep the in-app install action enabled.
      }
      if (wasDismissed) return;
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (!deferredPrompt || dismissed) return null;

  const handleInstall = async () => {
    try {
      await deferredPrompt.prompt();
      await deferredPrompt.userChoice;
    } catch {
      // ignore
    } finally {
      setDeferredPrompt(null);
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    try {
      sessionStorage.setItem("clearline_pwa_dismissed", "1");
    } catch {
      // ignore
    }
  };

  return (
    <div className={`fixed ${dashboardOpen ? "bottom-20" : "bottom-4"} left-4 right-4 z-40 flex items-center justify-between gap-3 rounded-xl border border-white/15 bg-[#0B1320] px-4 py-3 text-white shadow-xl sm:bottom-4 sm:left-auto sm:right-6 sm:w-80`}>
      <div className="min-w-0">
        <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#FFB000]">
          Install ClearLine App
        </div>
        <div className="text-xs text-slate-300 truncate">
          Fast parcel tracking &amp; warehouse addresses
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleInstall}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FFB000] hover:bg-[#F45B0B] text-[#0B1320] hover:text-white font-mono text-[11px] font-bold uppercase cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Install
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss install prompt"
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
