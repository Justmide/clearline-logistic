import { useState } from "react";
import { Search, Package, Plane, Ship, Truck, Clock, AlertCircle, Loader2 } from "lucide-react";
import { apiFetch } from "../utils/api";

export default function TrackPage() {
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  const handleTrack = async (e) => {
    e.preventDefault();
    const cleaned = query.trim();
    if (!cleaned) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const data = await apiFetch(`/api/packages/track/${encodeURIComponent(cleaned)}`);
      setResult(data.tracking);
    } catch (err) {
      setError(err.message || "Tracking number not found.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F5F7] text-[#0B1320] pt-24 pb-16 px-4">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-xs">
          <div className="font-mono text-xs uppercase tracking-wider font-bold text-[#F45B0B]">
            China → UK Live Corridor Tracking
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0B1320] mt-1">
            Track Your Shipment
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Enter your ClearLine tracking ID (e.g. CLE-12345-UK) or Chinese domestic courier number.
          </p>

          <form onSubmit={handleTrack} className="mt-5 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="CLE-88392-UK or SF18492049102"
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 font-mono text-sm outline-none focus:border-[#F45B0B]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="px-6 py-3 rounded-xl bg-[#FFB000] hover:bg-[#F45B0B] text-[#0B1320] hover:text-white font-mono text-xs font-bold uppercase cursor-pointer inline-flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Track"}
            </button>
          </form>

          {error && (
            <div className="mt-4 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {result && (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                {result.channel === "sea" ? (
                  <Ship className="w-5 h-5 text-[#F45B0B]" />
                ) : result.channel === "land" ? (
                  <Truck className="w-5 h-5 text-[#F45B0B]" />
                ) : (
                  <Plane className="w-5 h-5 text-[#F45B0B]" />
                )}
                <span className="font-mono text-lg font-extrabold">{result.trackingNo}</span>
              </div>
              <span className="px-3 py-1 rounded-lg bg-[#0B1320] text-[#FFB000] font-mono text-xs font-bold uppercase">
                {result.status.replace(/_/g, " ")}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <div className="font-mono uppercase text-[10px] text-slate-400">Origin Hub</div>
                <div className="font-semibold text-slate-800">{result.origin}</div>
              </div>
              <div>
                <div className="font-mono uppercase text-[10px] text-slate-400">Destination</div>
                <div className="font-semibold text-slate-800">{result.destination}</div>
              </div>
              <div>
                <div className="font-mono uppercase text-[10px] text-slate-400">ETA</div>
                <div className="font-mono font-bold text-[#825E12]">{result.estimatedDelivery}</div>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex items-start gap-2.5 text-xs">
              <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-mono uppercase text-[10px] text-slate-400">Latest Update</div>
                <div className="font-medium text-slate-800 mt-0.5">{result.lastLocation}</div>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-200">
              <div className="flex items-center gap-2 font-mono text-xs uppercase font-bold text-slate-700">
                <Package className="w-4 h-4 text-[#F45B0B]" />
                Corridor Timeline
              </div>
              {(result.timeline || []).map((step, i) => (
                <div key={step.id || i} className="flex items-start gap-3 text-xs">
                  <span
                    className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${
                      i === 0 ? "bg-[#F45B0B]" : "bg-slate-300"
                    }`}
                  />
                  <div className="flex-1">
                    <div className="flex justify-between gap-2">
                      <span className="font-bold text-slate-900">{step.title}</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {step.timestamp ? new Date(step.timestamp).toLocaleString("en-GB") : ""}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">{step.location}</div>
                    {step.note && <div className="text-slate-600 mt-0.5">{step.note}</div>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
