import { LoaderCircle } from "lucide-react";

export default function CargoPageLoader({ isVisible, label = "Loading ClearLine Express…" }) {
  return (
    <div
      aria-hidden={!isVisible}
      role={isVisible ? "status" : undefined}
      aria-live={isVisible ? "polite" : undefined}
      className={`fixed inset-0 z-[9999] flex items-center justify-center bg-white text-[#0B1320] transition-opacity duration-200 ${
        isVisible ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
    >
      <div className="flex flex-col items-center gap-4 px-6 text-center">
        <LoaderCircle className="h-8 w-8 animate-spin text-[#F45B0B]" aria-hidden="true" />
        <span className="text-sm font-medium text-slate-600">{label}</span>
      </div>
    </div>
  );
}
