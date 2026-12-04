import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  PackageCheck,
  FilePlus2,
  CheckCircle2,
  XCircle,
  MapPin,
  Search,
  RefreshCw,
  LogOut,
  Mail,
  Loader2,
  X,
  AlertCircle,
  ExternalLink,
  Truck,
} from "lucide-react";
import { refreshSession, logoutUser, getCurrentUser } from "../utils/auth";
import { apiFetch, getUploadUrl } from "../utils/api";
import { formatUkAddress } from "../utils/warehouses";

const FILTER_TABS = [
  { id: "all", label: "All" },
  { id: "incoming_logged", label: "Incoming" },
  { id: "received", label: "Received" },
  { id: "ship_out_requested", label: "Ship Out Req" },
  { id: "pending_payment", label: "Pending Pay" },
  { id: "payment_submitted", label: "Needs Approval" },
  { id: "shipped_out", label: "Shipped Out" },
  { id: "delivered", label: "Delivered" },
];

const TRACKING_PRESETS = [
  {
    stage: "shipped_out",
    title: "Package Shipped Out",
    location: "Shenzhen Bao'an Export Hub, CN",
    note: "Dispatched from China warehouse on international manifest.",
  },
  {
    stage: "export_customs",
    title: "China Export Customs Cleared",
    location: "Guangzhou / Shenzhen Customs Port, CN",
    note: "Export declaration cleared and loaded for UK departure.",
  },
  {
    stage: "in_transit",
    title: "In International Transit (China → UK)",
    location: "En Route to London Heathrow / Port of Felixstowe",
    note: "Cargo in transit along China–UK corridor.",
  },
  {
    stage: "uk_arrived",
    title: "Arrived at UK Port / Airport",
    location: "London Heathrow / Felixstowe Hub, UK",
    note: "Freight arrived in United Kingdom for customs processing.",
  },
  {
    stage: "uk_customs",
    title: "UK HMRC Customs Cleared (DDP)",
    location: "Heathrow Logistics Centre, London, UK",
    note: "DDP duty & VAT cleared. Handed to UK domestic courier.",
  },
  {
    stage: "out_for_delivery",
    title: "Out for UK Doorstep Delivery",
    location: "Local UK Delivery Depot",
    note: "Courier en route to recipient doorstep address.",
  },
  {
    stage: "delivered",
    title: "Delivered to Doorstep",
    location: "Recipient UK Doorstep",
    note: "Delivered and signed at recipient address.",
  },
];

function suggestRate(channel, weightKg) {
  const w = Number(weightKg) || 0;
  if (channel === "sea" || channel === "land") return 8;
  if (w <= 5) return 18;
  if (w <= 15) return 16;
  return 14;
}

function formatDate(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function AdminDashboardPage() {
  const navigate = useNavigate();
  const [admin, setAdmin] = useState(() => getCurrentUser());
  const [activeTab, setActiveTab] = useState("queue");
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [counts, setCounts] = useState({});
  const [packages, setPackages] = useState([]);
  const [emailLogs, setEmailLogs] = useState([]);
  const [errorBanner, setErrorBanner] = useState("");
  const [busyAction, setBusyAction] = useState(false);

  // Modal: Mark Received
  const [receivePkg, setReceivePkg] = useState(null);
  const [receiveForm, setReceiveForm] = useState({
    weightKg: "",
    dimensionsCm: "",
    hubLocation: "",
    warehouseNotes: "",
  });

  // Modal: Ship Out (Create Invoice)
  const [invoicePkg, setInvoicePkg] = useState(null);
  const [invoiceForm, setInvoiceForm] = useState({
    channel: "air",
    weightKg: "",
    ratePerKg: "18",
    ddpFee: "0",
    extraFee: "0",
    notes: "",
  });

  // Modal: Review / Approve / Reject Confirmation
  const [reviewPkg, setReviewPkg] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  // Modal: Update China -> Doorstep Tracking
  const [trackPkg, setTrackPkg] = useState(null);
  const [trackForm, setTrackForm] = useState({
    stage: "in_transit",
    title: "In International Transit (China → UK)",
    location: "",
    note: "",
    estimatedDelivery: "",
  });

  const loadOverview = useCallback(async () => {
    try {
      const session = await refreshSession();
      if (!session?.user) {
        navigate("/login", { replace: true });
        return;
      }
      if (session.user.role !== "admin") {
        navigate("/dashboard", { replace: true });
        return;
      }
      setAdmin(session.user);

      const params = new URLSearchParams();
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (searchQuery.trim()) params.set("q", searchQuery.trim());

      const data = await apiFetch(`/api/admin/overview?${params.toString()}`);
      setCounts(data.counts || {});
      setPackages(data.packages || []);
      setEmailLogs(data.emailLogs || []);
      setErrorBanner("");
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        navigate("/dashboard", { replace: true });
        return;
      }
      setErrorBanner(err.message || "Failed to load admin overview.");
    } finally {
      setLoading(false);
    }
  }, [navigate, statusFilter, searchQuery]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadOverview();
    });
    return () => {
      active = false;
    };
  }, [loadOverview]);

  const handleLogout = async () => {
    await logoutUser();
    navigate("/login");
  };

  const openReceiveModal = (pkg) => {
    setReceivePkg(pkg);
    setReceiveForm({
      weightKg: pkg.weightKg ? String(pkg.weightKg) : "",
      dimensionsCm: pkg.dimensionsCm || "",
      hubLocation:
        pkg.hubLocation ||
        (pkg.preferredChannel === "sea" ? "Guangzhou Sea Cargo Hub, CN" : "Shenzhen Bao'an Air Hub, CN"),
      warehouseNotes: pkg.warehouseNotes || "",
    });
  };

  const submitReceive = async (e) => {
    e.preventDefault();
    if (!receivePkg || busyAction) return;
    setBusyAction(true);
    setErrorBanner("");
    try {
      await apiFetch(`/api/admin/packages/${receivePkg.id}/receive`, {
        method: "POST",
        body: JSON.stringify({
          weightKg: Number(receiveForm.weightKg),
          dimensionsCm: receiveForm.dimensionsCm,
          hubLocation: receiveForm.hubLocation,
          warehouseNotes: receiveForm.warehouseNotes,
        }),
      });
      setReceivePkg(null);
      await loadOverview();
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setBusyAction(false);
    }
  };

  const openInvoiceModal = (pkg) => {
    const channel = pkg.preferredChannel || "air";
    const weight = pkg.weightKg || 1;
    setInvoicePkg(pkg);
    setInvoiceForm({
      channel,
      weightKg: String(weight),
      ratePerKg: String(suggestRate(channel, weight)),
      ddpFee: "0",
      extraFee: "0",
      notes: "",
    });
  };

  const submitCreateInvoice = async (e) => {
    e.preventDefault();
    if (!invoicePkg || busyAction) return;
    setBusyAction(true);
    setErrorBanner("");
    try {
      await apiFetch(`/api/admin/packages/${invoicePkg.id}/ship-out-invoice`, {
        method: "POST",
        body: JSON.stringify({
          channel: invoiceForm.channel,
          weightKg: Number(invoiceForm.weightKg),
          ratePerKg: Number(invoiceForm.ratePerKg),
          ddpFee: Number(invoiceForm.ddpFee) || 0,
          extraFee: Number(invoiceForm.extraFee) || 0,
          notes: invoiceForm.notes,
        }),
      });
      setInvoicePkg(null);
      await loadOverview();
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleApproveInvoice = async (pkg, manualVerified = false) => {
    if (busyAction) return;
    setBusyAction(true);
    setErrorBanner("");
    try {
      await apiFetch(`/api/admin/packages/${pkg.id}/approve-invoice`, {
        method: "POST",
        body: JSON.stringify({ manualVerified }),
      });
      setReviewPkg(null);
      await loadOverview();
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleRejectInvoice = async (e) => {
    e.preventDefault();
    if (!reviewPkg || !rejectReason.trim() || busyAction) return;
    setBusyAction(true);
    setErrorBanner("");
    try {
      await apiFetch(`/api/admin/packages/${reviewPkg.id}/reject-invoice`, {
        method: "POST",
        body: JSON.stringify({ reason: rejectReason.trim() }),
      });
      setReviewPkg(null);
      setRejectReason("");
      await loadOverview();
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setBusyAction(false);
    }
  };

  const openTrackingModal = (pkg) => {
    setTrackPkg(pkg);
    const preset = TRACKING_PRESETS[2];
    setTrackForm({
      stage: preset.stage,
      title: preset.title,
      location: preset.location,
      note: preset.note,
      estimatedDelivery: pkg.estimatedDelivery || "",
    });
  };

  const submitTrackingUpdate = async (e) => {
    e.preventDefault();
    if (!trackPkg || busyAction) return;
    setBusyAction(true);
    setErrorBanner("");
    try {
      await apiFetch(`/api/admin/packages/${trackPkg.id}/tracking`, {
        method: "POST",
        body: JSON.stringify(trackForm),
      });
      setTrackPkg(null);
      await loadOverview();
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setBusyAction(false);
    }
  };

  const previewInvoiceTotal =
    (Number(invoiceForm.weightKg) || 0) * (Number(invoiceForm.ratePerKg) || 0) +
    (Number(invoiceForm.ddpFee) || 0) +
    (Number(invoiceForm.extraFee) || 0);

  return (
    <div className="min-h-screen bg-[#F4F5F7] text-[#0B1320] pt-20 sm:pt-24 pb-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {errorBanner && (
          <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span className="font-medium">{errorBanner}</span>
            </div>
            <button onClick={() => setErrorBanner("")} className="p-1 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Header */}
        <div className="bg-[#0B1320] text-white rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-[#FFB000] font-bold">
              ClearLine Operations Admin
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold mt-0.5">
              Warehouse Intake, Invoicing &amp; Corridor Dispatch
            </h1>
            <p className="text-xs text-slate-300 mt-1">
              Signed in as {admin?.name} ({admin?.email}) · All stage updates email both Client and Admin simultaneously.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={loadOverview}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 font-mono text-xs font-bold uppercase cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => navigate("/dashboard")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 font-mono text-xs font-bold uppercase cursor-pointer"
            >
              Client View
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F45B0B] hover:bg-orange-600 font-mono text-xs font-bold uppercase cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {[
            { label: "Total", value: counts.total ?? 0 },
            { label: "Incoming", value: counts.incoming_logged ?? 0 },
            { label: "Received", value: counts.received ?? 0 },
            { label: "Ship Req", value: counts.ship_out_requested ?? 0 },
            { label: "Pending Pay", value: counts.pending_payment ?? 0 },
            { label: "Needs Approval", value: counts.payment_submitted ?? 0, highlight: true },
            { label: "Shipped / Transit", value: (counts.shipped_out ?? 0) + (counts.in_transit ?? 0) },
          ].map((k) => (
            <div
              key={k.label}
              className={`rounded-xl border p-3.5 bg-white ${
                k.highlight ? "border-[#F45B0B] ring-1 ring-[#F45B0B]/20" : "border-slate-200"
              }`}
            >
              <div className="font-mono text-[10px] uppercase text-slate-500 font-bold">
                {k.label}
              </div>
              <div className="font-mono text-2xl font-extrabold text-[#0B1320] mt-1">
                {k.value}
              </div>
            </div>
          ))}
        </div>

        {/* Tabs & Search */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("queue")}
                className={`px-3.5 py-2 rounded-lg font-mono text-xs font-bold uppercase cursor-pointer ${
                  activeTab === "queue"
                    ? "bg-[#0B1320] text-[#FFB000]"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                Shipments Queue ({packages.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab("emails")}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-mono text-xs font-bold uppercase cursor-pointer ${
                  activeTab === "emails"
                    ? "bg-[#0B1320] text-[#FFB000]"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                Mail Dispatch Log ({emailLogs.length})
              </button>
            </div>

            {activeTab === "queue" && (
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search CLE#, CN#, Suite, Email…"
                    className="pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm w-full sm:w-64 outline-none focus:border-[#F45B0B]"
                  />
                </div>
              </div>
            )}
          </div>

          {activeTab === "queue" && (
            <>
              <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-1.5">
                {FILTER_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg font-mono text-[11px] font-bold uppercase cursor-pointer border ${
                      statusFilter === tab.id
                        ? "bg-[#FFB000] text-[#0B1320] border-[#FFB000]"
                        : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {loading ? (
                <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading admin queue…
                </div>
              ) : packages.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  No shipments match the selected filter.
                </div>
              ) : (
                <ul className="divide-y divide-slate-200">
                  {packages.map((pkg) => {
                    const canReceive = pkg.status === "incoming_logged";
                    const canCreateInvoice = ["received", "ship_out_requested"].includes(pkg.status);
                    const canReviewInvoice =
                      pkg.invoice && ["pending_payment", "payment_submitted"].includes(pkg.status);
                    const canUpdateTracking = [
                      "shipped_out",
                      "export_customs",
                      "in_transit",
                      "uk_arrived",
                      "uk_customs",
                      "out_for_delivery",
                      "delivered",
                    ].includes(pkg.status);

                    return (
                      <li key={pkg.id} className="p-5 sm:p-6 space-y-3">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono font-extrabold text-sm text-[#0B1320]">
                                {pkg.trackingNo}
                              </span>
                              <span className="px-2 py-0.5 rounded bg-[#FFB000]/20 text-[#825E12] font-mono text-[11px] font-bold">
                                {pkg.suiteId}
                              </span>
                              <span className="font-mono text-xs text-slate-500">
                                CN: {pkg.domesticTracking} ({pkg.carrier})
                              </span>
                              <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-bold uppercase text-slate-700">
                                {pkg.status.replace(/_/g, " ")}
                              </span>
                            </div>
                            <div className="text-xs text-slate-600">
                              <strong>{pkg.userName}</strong> ({pkg.userEmail}) · {pkg.itemDescription}{" "}
                              ({pkg.quantity}x) ·{" "}
                              <strong>{pkg.weightKg ? `${pkg.weightKg} kg` : "Unweighed"}</strong> · UK
                              Dest: {formatUkAddress(pkg.deliveryAddress)}
                            </div>
                          </div>

                          {/* Admin Action Buttons */}
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {canReceive && (
                              <button
                                type="button"
                                onClick={() => openReceiveModal(pkg)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-mono text-xs font-bold uppercase cursor-pointer"
                              >
                                <PackageCheck className="w-3.5 h-3.5" />
                                Mark Received
                              </button>
                            )}

                            {canCreateInvoice && (
                              <button
                                type="button"
                                onClick={() => openInvoiceModal(pkg)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#FFB000] hover:bg-[#F45B0B] text-[#0B1320] hover:text-white font-mono text-xs font-bold uppercase cursor-pointer"
                              >
                                <FilePlus2 className="w-3.5 h-3.5" />
                                Ship Out (Create Invoice)
                              </button>
                            )}

                            {canReviewInvoice && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewPkg(pkg);
                                  setRejectReason("");
                                }}
                                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-mono text-xs font-bold uppercase cursor-pointer ${
                                  pkg.status === "payment_submitted"
                                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                                    : "bg-slate-800 hover:bg-slate-900 text-white"
                                }`}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {pkg.status === "payment_submitted"
                                  ? "Review & Approve Invoice"
                                  : "Invoice Pending Payment"}
                              </button>
                            )}

                            {canUpdateTracking && (
                              <button
                                type="button"
                                onClick={() => openTrackingModal(pkg)}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B1320] hover:bg-[#F45B0B] text-white font-mono text-xs font-bold uppercase cursor-pointer"
                              >
                                <Truck className="w-3.5 h-3.5" />
                                Update Tracking
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Latest status & Invoice Summary */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-slate-700">
                            <span className="font-mono text-[10px] uppercase text-slate-400 block">
                              Latest Checkpoint
                            </span>
                            {pkg.lastLocation}
                          </div>
                          {pkg.invoice && (
                            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 flex items-center justify-between gap-2">
                              <div>
                                <span className="font-mono text-[10px] uppercase text-slate-400 block">
                                  Invoice {pkg.invoice.invoiceNo} ({pkg.invoice.status})
                                </span>
                                <span className="font-mono font-bold text-[#0B1320]">
                                  £{Number(pkg.invoice.totalGbp).toFixed(2)} ·{" "}
                                  {pkg.invoice.channel?.toUpperCase()} ({pkg.invoice.weightKg} kg)
                                </span>
                              </div>
                              {pkg.invoice.paymentProof?.uploadId && (
                                <a
                                  href={getUploadUrl(pkg.invoice.paymentProof.uploadId)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 font-mono text-xs font-bold text-[#F45B0B] hover:underline"
                                >
                                  Proof <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}

          {activeTab === "emails" && (
            <div className="divide-y divide-slate-200">
              {emailLogs.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  No email notifications logged yet.
                </div>
              ) : (
                emailLogs.map((log) => (
                  <div key={log.id} className="p-4 sm:px-6 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 font-mono">
                        <span className="font-bold text-[#0B1320]">{log.trackingNo}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600">{log.suiteId}</span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-[10px] uppercase font-bold">
                          {log.provider === "resend" ? `Resend: ${log.status}` : "DB Audit Log"}
                        </span>
                      </div>
                      <div className="font-bold text-slate-800 mt-0.5">{log.subject}</div>
                      <div className="text-slate-500 mt-0.5">
                        User: {log.userRecipient} · Admin: {(log.adminRecipients || []).join(", ")}
                      </div>
                      {log.error && <div className="text-red-600 mt-0.5">Error: {log.error}</div>}
                    </div>
                    <span className="font-mono text-[11px] text-slate-400 shrink-0">
                      {formatDate(log.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── MODAL: Mark Received ─────────────────────────────────────── */}
      {receivePkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold">
                Mark Received — {receivePkg.trackingNo}
              </span>
              <button onClick={() => setReceivePkg(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitReceive} className="p-6 space-y-4">
              <label className="block">
                <span className="block font-mono text-xs uppercase font-bold text-slate-600 mb-1">
                  Verified Weight (kg) *
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={receiveForm.weightKg}
                  onChange={(e) => setReceiveForm({ ...receiveForm, weightKg: e.target.value })}
                  placeholder="e.g. 4.5"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm"
                />
              </label>
              <label className="block">
                <span className="block font-mono text-xs uppercase font-bold text-slate-600 mb-1">
                  Dimensions (cm, optional)
                </span>
                <input
                  type="text"
                  value={receiveForm.dimensionsCm}
                  onChange={(e) => setReceiveForm({ ...receiveForm, dimensionsCm: e.target.value })}
                  placeholder="e.g. 40 x 30 x 25"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm"
                />
              </label>
              <label className="block">
                <span className="block font-mono text-xs uppercase font-bold text-slate-600 mb-1">
                  Receiving Hub
                </span>
                <input
                  type="text"
                  value={receiveForm.hubLocation}
                  onChange={(e) => setReceiveForm({ ...receiveForm, hubLocation: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <label className="block">
                <span className="block font-mono text-xs uppercase font-bold text-slate-600 mb-1">
                  Inspection Note
                </span>
                <input
                  type="text"
                  value={receiveForm.warehouseNotes}
                  onChange={(e) => setReceiveForm({ ...receiveForm, warehouseNotes: e.target.value })}
                  placeholder="Parcel intact, checked and repacked"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setReceivePkg(null)}
                  className="px-4 py-2 font-mono text-xs uppercase font-bold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-mono text-xs font-bold uppercase cursor-pointer"
                >
                  {busyAction ? "Saving…" : "Confirm Received & Notify"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: Ship Out (Create Invoice) ─────────────────────────── */}
      {invoicePkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold">
                Ship Out (Create Invoice) — {invoicePkg.trackingNo}
              </span>
              <button onClick={() => setInvoicePkg(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitCreateInvoice} className="p-6 space-y-3.5">
              <p className="text-xs text-slate-600 bg-amber-50 border border-amber-200 rounded-xl p-3">
                Creating this invoice puts Ship Out in <strong>Pending Payment</strong> until the client pays and uploads confirmation.
              </p>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="block font-mono text-[11px] uppercase font-bold text-slate-600 mb-1">
                    Channel
                  </span>
                  <select
                    value={invoiceForm.channel}
                    onChange={(e) => {
                      const ch = e.target.value;
                      setInvoiceForm((prev) => ({
                        ...prev,
                        channel: ch,
                        ratePerKg: String(suggestRate(ch, prev.weightKg)),
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="air">Air Freight</option>
                    <option value="sea">Sea Freight</option>
                    <option value="land">Land Truck</option>
                  </select>
                </label>

                <label className="block">
                  <span className="block font-mono text-[11px] uppercase font-bold text-slate-600 mb-1">
                    Weight (kg) *
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={invoiceForm.weightKg}
                    onChange={(e) => {
                      const w = e.target.value;
                      setInvoiceForm((prev) => ({
                        ...prev,
                        weightKg: w,
                        ratePerKg: String(suggestRate(prev.channel, w)),
                      }));
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="block font-mono text-[10px] uppercase font-bold text-slate-600 mb-1">
                    Rate (£/kg)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={invoiceForm.ratePerKg}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, ratePerKg: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                  />
                </label>
                <label className="block">
                  <span className="block font-mono text-[10px] uppercase font-bold text-slate-600 mb-1">
                    DDP Fee (£)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={invoiceForm.ddpFee}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, ddpFee: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                  />
                </label>
                <label className="block">
                  <span className="block font-mono text-[10px] uppercase font-bold text-slate-600 mb-1">
                    Extra (£)
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={invoiceForm.extraFee}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, extraFee: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                  />
                </label>
              </div>

              <input
                type="text"
                value={invoiceForm.notes}
                onChange={(e) => setInvoiceForm({ ...invoiceForm, notes: e.target.value })}
                placeholder="Optional invoice notes (e.g. Consolidation repacking included)"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />

              <div className="rounded-xl bg-[#0B1320] text-white px-4 py-3 flex items-center justify-between">
                <span className="font-mono text-xs uppercase text-white/70">Invoice Total</span>
                <span className="font-mono text-lg font-extrabold text-[#FFB000]">
                  £{previewInvoiceTotal.toFixed(2)}
                </span>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInvoicePkg(null)}
                  className="px-4 py-2 font-mono text-xs uppercase font-bold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-5 py-2.5 rounded-lg bg-[#FFB000] hover:bg-[#F45B0B] text-[#0B1320] hover:text-white font-mono text-xs font-bold uppercase cursor-pointer"
                >
                  {busyAction ? "Creating…" : "Create Invoice & Pend Ship Out"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: Review & Approve Invoice ──────────────────────────── */}
      {reviewPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold">
                Invoice Approval — {reviewPkg.invoice?.invoiceNo}
              </span>
              <button onClick={() => setReviewPkg(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs space-y-1">
                <div>
                  Client: <strong>{reviewPkg.userName}</strong> ({reviewPkg.suiteId})
                </div>
                <div>
                  Amount Due:{" "}
                  <strong className="font-mono text-base">
                    £{Number(reviewPkg.invoice?.totalGbp || 0).toFixed(2)}
                  </strong>
                </div>
                <div>
                  Proof Status: <strong className="uppercase">{reviewPkg.invoice?.status}</strong>
                </div>
                {reviewPkg.invoice?.paymentProof?.referenceNote && (
                  <div>Client Note: {reviewPkg.invoice.paymentProof.referenceNote}</div>
                )}
              </div>

              {reviewPkg.invoice?.paymentProof?.simulated ? (
                <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900">
                  Simulated Stripe test payment submitted. No card was charged; approve this demo payment to continue the sample workflow.
                </div>
              ) : reviewPkg.invoice?.paymentProof?.uploadId ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="font-bold text-slate-700">Uploaded Payment Confirmation</span>
                    <a
                      href={getUploadUrl(reviewPkg.invoice.paymentProof.uploadId)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#F45B0B] hover:underline inline-flex items-center gap-1"
                    >
                      Open Full File <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  {reviewPkg.invoice.paymentProof.mimeType?.startsWith("image/") ? (
                    <img
                      src={getUploadUrl(reviewPkg.invoice.paymentProof.uploadId)}
                      alt="Payment confirmation receipt"
                      className="max-h-72 w-full object-contain rounded-xl border border-slate-200 bg-slate-50"
                    />
                  ) : (
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs font-mono">
                      PDF Receipt: {reviewPkg.invoice.paymentProof.fileName}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  No payment record has been submitted. Ship out remains pending.
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={busyAction || !reviewPkg.invoice?.paymentProof}
                  onClick={() => handleApproveInvoice(reviewPkg, false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-mono text-xs font-bold uppercase cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Approve Invoice → Package Shipped Out
                </button>
              </div>

              {reviewPkg.invoice?.paymentProof && (
                <form onSubmit={handleRejectInvoice} className="pt-3 border-t border-slate-200 space-y-2">
                  <div className="font-mono text-[11px] uppercase font-bold text-slate-600">
                    Or Reject Confirmation
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Reason (e.g. Amount mismatch / blurry image)"
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white font-mono text-xs font-bold uppercase cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Reject
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: Update Tracking China -> Doorstep ─────────────────── */}
      {trackPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold">
                Update China → Doorstep Tracking — {trackPkg.trackingNo}
              </span>
              <button onClick={() => setTrackPkg(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitTrackingUpdate} className="p-6 space-y-4">
              <div>
                <div className="font-mono text-[10px] uppercase font-bold text-slate-500 mb-2">
                  Quick Movement Presets
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {TRACKING_PRESETS.map((p) => (
                    <button
                      key={p.stage}
                      type="button"
                      onClick={() =>
                        setTrackForm((prev) => ({
                          ...prev,
                          stage: p.stage,
                          title: p.title,
                          location: p.location,
                          note: p.note,
                        }))
                      }
                      className={`px-2.5 py-1 rounded-lg font-mono text-[10px] font-bold uppercase border cursor-pointer ${
                        trackForm.stage === p.stage
                          ? "bg-[#0B1320] text-[#FFB000] border-[#0B1320]"
                          : "bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      {p.stage.replace(/_/g, " ")}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block">
                <span className="block font-mono text-xs uppercase font-bold text-slate-600 mb-1">
                  Checkpoint Title *
                </span>
                <input
                  type="text"
                  required
                  value={trackForm.title}
                  onChange={(e) => setTrackForm({ ...trackForm, title: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </label>

              <label className="block">
                <span className="block font-mono text-xs uppercase font-bold text-slate-600 mb-1">
                  Current Location *
                </span>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={trackForm.location}
                    onChange={(e) => setTrackForm({ ...trackForm, location: e.target.value })}
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </label>

              <label className="block">
                <span className="block font-mono text-xs uppercase font-bold text-slate-600 mb-1">
                  Movement Details / Note
                </span>
                <input
                  type="text"
                  value={trackForm.note}
                  onChange={(e) => setTrackForm({ ...trackForm, note: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </label>

              <label className="block">
                <span className="block font-mono text-xs uppercase font-bold text-slate-600 mb-1">
                  Updated ETA (optional)
                </span>
                <input
                  type="text"
                  value={trackForm.estimatedDelivery}
                  onChange={(e) =>
                    setTrackForm({ ...trackForm, estimatedDelivery: e.target.value })
                  }
                  placeholder="e.g. 2 business days"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setTrackPkg(null)}
                  className="px-4 py-2 font-mono text-xs uppercase font-bold text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-5 py-2.5 rounded-lg bg-[#0B1320] hover:bg-[#F45B0B] text-white font-mono text-xs font-bold uppercase cursor-pointer"
                >
                  {busyAction ? "Updating…" : "Post Update & Email Both"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
