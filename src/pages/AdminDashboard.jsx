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
  Send,
} from "lucide-react";
import { refreshSession, logoutUser, getCurrentUser } from "../utils/auth";
import { apiFetch, getUploadUrl } from "../utils/api";
import { formatUkAddress, getWarehouseAddresses } from "../utils/warehouses";

const FILTER_TABS = [
  { id: "all", label: "All" },
  { id: "in_review", label: "Needs review" },
  { id: "received", label: "Received" },
  { id: "ship_out_requested", label: "Shipping requested" },
  { id: "pending_payment", label: "Awaiting payment" },
  { id: "payment_submitted", label: "Payment review" },
  { id: "shipped_out", label: "Shipped" },
  { id: "delivered", label: "Delivered" },
];

const TRACKING_PRESETS = [
  {
    stage: "shipped_out",
    title: "Left China warehouse",
    location: "China warehouse",
    note: "Your parcel is on its way to the UK.",
  },
  {
    stage: "export_customs",
    title: "Cleared customs in China",
    location: "China",
    note: "Your parcel has cleared customs and is ready to leave China.",
  },
  {
    stage: "in_transit",
    title: "On the way to the UK",
    location: "In transit",
    note: "Your parcel is travelling to the United Kingdom.",
  },
  {
    stage: "uk_arrived",
    title: "Arrived in the UK",
    location: "United Kingdom",
    note: "Your parcel has arrived in the United Kingdom.",
  },
  {
    stage: "uk_customs",
    title: "Cleared UK customs",
    location: "United Kingdom",
    note: "Your parcel has cleared customs and will continue to delivery.",
  },
  {
    stage: "out_for_delivery",
    title: "Out for delivery",
    location: "Your local delivery area",
    note: "Your parcel is on its way to your address.",
  },
  {
    stage: "delivered",
    title: "Delivered",
    location: "Your address",
    note: "Your parcel has been delivered.",
  },
];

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
  const [customerStats, setCustomerStats] = useState({ total: 0, completeProfiles: 0 });
  const [revenue, setRevenue] = useState({ receivedGbp: 0, paidInvoices: 0 });
  const [warehouseForm, setWarehouseForm] = useState(() => getWarehouseAddresses().air);
  const [emailRecipient, setEmailRecipient] = useState("one");
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerOptions, setCustomerOptions] = useState([]);
  const [customerLoading, setCustomerLoading] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailMessage, setEmailMessage] = useState("");
  const [adminNotice, setAdminNotice] = useState("");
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

  // Modal: Set Air and Sea prices
  const [invoicePkg, setInvoicePkg] = useState(null);
  const [invoiceForm, setInvoiceForm] = useState({ airRatePerKg: "18", airExtraFee: "0", seaRatePerKg: "8", seaExtraFee: "0", notes: "" });

  // Modal: Review / Approve / Reject Confirmation
  const [reviewPkg, setReviewPkg] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  // Modal: Update China -> Doorstep Tracking
  const [trackPkg, setTrackPkg] = useState(null);
  const [trackForm, setTrackForm] = useState({
    stage: "in_transit",
    title: "On the way to the UK",
    location: "In transit",
    note: "Your parcel is travelling to the United Kingdom.",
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
      setCustomerStats(data.customerStats || { total: 0, completeProfiles: 0 });
      setRevenue(data.revenue || { receivedGbp: 0, paidInvoices: 0 });
      const warehouseData = await apiFetch("/api/admin/warehouse");
      setWarehouseForm(warehouseData.warehouse || getWarehouseAddresses().air);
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

  useEffect(() => {
    if (activeTab !== "compose" || emailRecipient !== "one") return undefined;
    let active = true;
    setCustomerLoading(true);
    const timer = setTimeout(async () => {
      try {
        const data = await apiFetch(`/api/admin/customers?q=${encodeURIComponent(customerSearch)}`);
        if (active) setCustomerOptions(data.customers || []);
      } catch (err) {
        if (active) setErrorBanner(err.message || "Could not load customers.");
      } finally {
        if (active) setCustomerLoading(false);
      }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [activeTab, emailRecipient, customerSearch]);

  const handleLogout = async () => {
    await logoutUser();
    navigate("/login");
  };

  const saveWarehouse = async (event) => {
    event.preventDefault();
    setBusyAction(true);
    setErrorBanner("");
    setAdminNotice("");
    try {
      const data = await apiFetch("/api/admin/warehouse", { method: "PUT", body: JSON.stringify(warehouseForm) });
      setWarehouseForm(data.warehouse);
      setAdminNotice("China warehouse details saved. Customers will see the new address after refreshing.");
    } catch (err) {
      setErrorBanner(err.message || "Could not save warehouse details.");
    } finally {
      setBusyAction(false);
    }
  };

  const sendAdminEmail = async (event) => {
    event.preventDefault();
    const recipient = emailRecipient === "all" ? "all" : selectedCustomerId;
    if (recipient !== "all" && !recipient) {
      setErrorBanner("Search for and select a customer first.");
      return;
    }
    if (recipient === "all" && !window.confirm(`Send this email to all ${customerStats.total} customers? Each customer receives a separate email.`)) return;
    setBusyAction(true);
    setErrorBanner("");
    setAdminNotice("");
    try {
      const result = await apiFetch("/api/admin/email", { method: "POST", body: JSON.stringify({ recipient, subject: emailSubject, message: emailMessage }) });
      setAdminNotice(`Email sent to ${result.sent} customer${result.sent === 1 ? "" : "s"}${result.failed ? `; ${result.failed} failed` : ""}.`);
      setEmailSubject("");
      setEmailMessage("");
      await loadOverview();
    } catch (err) {
      setErrorBanner(err.message || "Could not send the email.");
    } finally {
      setBusyAction(false);
    }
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
    setInvoicePkg(pkg);
    setInvoiceForm({
      airRatePerKg: String(pkg.shippingRates?.air?.ratePerKg || 18),
      airExtraFee: String(pkg.shippingRates?.air?.extraFee || 0),
      seaRatePerKg: String(pkg.shippingRates?.sea?.ratePerKg || 8),
      seaExtraFee: String(pkg.shippingRates?.sea?.extraFee || 0),
      notes: pkg.shippingRates?.air?.notes || "",
    });
  };

  const submitCreateInvoice = async (e) => {
    e.preventDefault();
    if (!invoicePkg || busyAction) return;
    setBusyAction(true);
    setErrorBanner("");
    try {
      await apiFetch(`/api/admin/packages/${invoicePkg.id}/shipping-rates`, {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(Object.entries(invoiceForm).map(([key, value]) => [key, key === "notes" ? value : Number(value)]))),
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
        {adminNotice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">{adminNotice}</div>}

        {/* Header */}
        <div className="bg-[#0B1320] text-white rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="font-mono text-[11px] uppercase tracking-wider text-[#FFB000] font-bold">
              Parcel Admin
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold mt-0.5">
              Manage parcels and customer updates
            </h1>
            <p className="text-xs text-slate-300 mt-1">
              Signed in as {admin?.name} ({admin?.email}). Parcel updates are emailed automatically.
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
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-9 gap-3">
          {[
            { label: "Total packages", value: counts.total ?? 0 },
            { label: "In Review", value: (counts.in_review ?? 0) + (counts.incoming_logged ?? 0) },
            { label: "At warehouse", value: counts.received ?? 0 },
            { label: "Shipping requested", value: counts.ship_out_requested ?? 0 },
            { label: "Awaiting payment", value: counts.pending_payment ?? 0 },
            { label: "Payment review", value: counts.payment_submitted ?? 0, highlight: true },
            { label: "Shipped or in transit", value: (counts.shipped_out ?? 0) + (counts.in_transit ?? 0) },
            { label: "Customers", value: customerStats.total },
            { label: "Profiles complete", value: customerStats.completeProfiles },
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
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3"><div><p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">Revenue from approved invoices</p><p className="mt-0.5 text-xs text-emerald-700">{revenue.paidInvoices} invoice{revenue.paidInvoices === 1 ? "" : "s"} approved. This is revenue, not profit. Simulated payments do not move real money.</p></div><strong className="font-mono text-xl font-extrabold text-emerald-900">£{Number(revenue.receivedGbp).toFixed(2)}</strong></section>

        {/* Tabs & Search */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab("queue")}
                className={`px-3.5 py-2 rounded-lg font-mono text-xs font-bold uppercase cursor-pointer ${
                  activeTab === "queue"
                    ? "bg-[#0B1320] text-[#FFB000]"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                Packages ({packages.length})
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
                Email History ({emailLogs.length})
              </button>
              <button type="button" onClick={() => { setActiveTab("warehouse"); setAdminNotice(""); }} className={`px-3.5 py-2 rounded-lg font-mono text-xs font-bold uppercase cursor-pointer ${activeTab === "warehouse" ? "bg-[#0B1320] text-[#FFB000]" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
                China Warehouse
              </button>
              <button type="button" onClick={() => { setActiveTab("compose"); setAdminNotice(""); }} className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-mono text-xs font-bold uppercase cursor-pointer ${activeTab === "compose" ? "bg-[#0B1320] text-[#FFB000]" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>
                <Send className="w-3.5 h-3.5" /> Send email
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
                    placeholder="Search CLE#, CN#, Suite, EmailÃ¢â‚¬Â¦"
                    className="pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm w-full sm:w-64 outline-none focus:border-[#F45B0B]"
                  />
                </div>
              </div>
            )}
          </div>

          {activeTab === "warehouse" && (
            <form onSubmit={saveWarehouse} className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
              <div className="sm:col-span-2"><h2 className="text-base font-bold text-[#0B1320]">China warehouse receiving details</h2><p className="mt-1 text-xs text-slate-500">Updates the address shown to customers in their account and copy-address details.</p></div>
              {[["recipientCn", "Recipient name (Chinese)"], ["recipientEn", "Recipient name (English)"], ["phone", "Warehouse phone"], ["markingCode", "Customer marking code"], ["postcode", "Postcode (optional)"], ["addressCn", "Warehouse address (Chinese)"], ["addressEn", "Warehouse address (English)"]].map(([key, label]) => (
                <label key={key} className={`block text-xs font-bold text-slate-600 ${key.startsWith("address") ? "sm:col-span-2" : ""}`}>
                  {label}
                  {key.startsWith("address") ? <textarea required={key !== "postcode"} rows={3} maxLength={500} value={warehouseForm[key] || ""} onChange={(event) => setWarehouseForm({ ...warehouseForm, [key]: event.target.value })} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-normal" /> : <input required={key !== "postcode"} maxLength={key === "phone" ? 40 : 100} value={warehouseForm[key] || ""} onChange={(event) => setWarehouseForm({ ...warehouseForm, [key]: event.target.value })} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-normal" />}
                </label>
              ))}
              <div className="sm:col-span-2"><button disabled={busyAction} className="rounded-xl bg-[#0B1320] px-5 py-3 text-sm font-bold text-white disabled:opacity-60">{busyAction ? "Saving..." : "Save warehouse address"}</button></div>
            </form>
          )}

          {activeTab === "compose" && (
            <form onSubmit={sendAdminEmail} className="mx-auto grid w-full max-w-2xl gap-4 p-5 sm:p-6">
              <div><h2 className="text-base font-bold text-[#0B1320]">Send an email</h2><p className="mt-1 text-xs text-slate-500">Choose one customer or send the same message to everyone.</p></div>
              <label className="block text-xs font-bold text-slate-600">Recipients<select value={emailRecipient} onChange={(event) => setEmailRecipient(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal"><option value="one">One customer</option><option value="all">All customers ({customerStats.total})</option></select></label>
              {emailRecipient === "one" && <div className="grid gap-2"><label className="block text-xs font-bold text-slate-600">Find a customer<input type="search" maxLength={80} value={customerSearch} onChange={(event) => { setCustomerSearch(event.target.value); setSelectedCustomerId(""); }} placeholder="Search name, email or suite" className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-normal" /></label><label className="block text-xs font-bold text-slate-600">Customer<select required disabled={customerLoading} value={selectedCustomerId} onChange={(event) => setSelectedCustomerId(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-normal"><option value="">{customerLoading ? "Loading customers..." : "Select a customer"}</option>{customerOptions.map((customer) => <option key={customer.id} value={customer.id}>{customer.name} / {customer.suiteId} / {customer.email}</option>)}</select></label></div>}
              <label className="block text-xs font-bold text-slate-600">Subject<input required minLength={3} maxLength={120} value={emailSubject} onChange={(event) => setEmailSubject(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-normal" /></label>
              <label className="block text-xs font-bold text-slate-600">Message<textarea required minLength={2} maxLength={5000} rows={7} value={emailMessage} onChange={(event) => setEmailMessage(event.target.value)} className="mt-1.5 w-full resize-y rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-normal" /></label>
              <button disabled={busyAction} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B1320] px-5 py-3 text-sm font-bold text-white disabled:opacity-60"><Send className="h-4 w-4" />{busyAction ? "Sending..." : emailRecipient === "all" ? `Email all ${customerStats.total} customers` : "Send email"}</button>
            </form>
          )}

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
                  Loading admin queueÃ¢â‚¬Â¦
                </div>
              ) : packages.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  No shipments match the selected filter.
                </div>
              ) : (
                <ul className="divide-y divide-slate-200">
                  {packages.map((pkg) => {
                    const canReceive = pkg.status === "in_review" || pkg.status === "incoming_logged";
                    const canCreateInvoice = pkg.status === "received";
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
                              <strong>{pkg.userName}</strong> ({pkg.userEmail})  |  {pkg.itemDescription}{" "}
                              ({pkg.quantity}x)  | {" "}
                              <strong>{pkg.weightKg ? `${pkg.weightKg} kg` : "Unweighed"}</strong>  |  UK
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
                                Set Air & Sea Prices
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
                                  £{Number(pkg.invoice.totalGbp).toFixed(2)}  | {" "}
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
                  No email history yet.
                </div>
              ) : (
                emailLogs.map((log) => (
                  <div key={log.id} className="p-4 sm:px-6 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2 font-mono">
                        <span className="font-bold text-[#0B1320]">{log.eventType === "admin_message" ? "Customer email" : log.trackingNo}</span>
                        {log.suiteId && <><span className="text-slate-400"> | </span><span className="text-slate-600">{log.suiteId}</span></>}
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-[10px] uppercase font-bold">
                          {log.status === "sent" ? "Sent" : log.status === "failed" ? "Failed" : "Logged"}
                        </span>
                      </div>
                      <div className="font-bold text-slate-800 mt-0.5">{log.subject}</div>
                      <div className="text-slate-500 mt-0.5">
                        To: {log.userRecipient}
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

      {/* Ã¢â€â‚¬Ã¢â€â‚¬ MODAL: Mark Received Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ */}
      {receivePkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold">
                Mark Received Ã¢â‚¬â€ {receivePkg.trackingNo}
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
                  {busyAction ? "Saving..." : "Confirm Received & Notify"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Ã¢â€â‚¬Ã¢â€â‚¬ MODAL: Set Air and Sea Prices Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ */}
      {invoicePkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold">
                Set Air and Sea Prices Ã¢â‚¬â€ {invoicePkg.trackingNo}
              </span>
              <button onClick={() => setInvoicePkg(null)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submitCreateInvoice} className="p-6 space-y-4">
              <p className="text-xs text-slate-600 bg-sky-50 border border-sky-200 rounded-xl p-3">Set both shipping prices. The customer chooses a method and receives its invoice after selecting Ship Out.</p>
              <p className="text-xs font-semibold text-slate-700">Verified package weight: {invoicePkg.weightKg} kg</p>
              <div className="grid grid-cols-2 gap-3">
                {[["airRatePerKg", "Air price (£/kg)"], ["airExtraFee", "Air extra (£)"], ["seaRatePerKg", "Sea price (£/kg)"], ["seaExtraFee", "Sea extra (£)"]].map(([key, label]) => <label key={key} className="text-xs font-bold text-slate-600">{label}<input type="number" min={key.endsWith("RatePerKg") ? "0.01" : "0"} step="0.01" required value={invoiceForm[key]} onChange={(e) => setInvoiceForm({ ...invoiceForm, [key]: e.target.value })} className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm" /></label>)}
              </div>
              <input type="text" value={invoiceForm.notes} onChange={(e) => setInvoiceForm({ ...invoiceForm, notes: e.target.value })} placeholder="Optional invoice notes" className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm" />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setInvoicePkg(null)} className="px-4 py-2 font-mono text-xs uppercase font-bold text-slate-600 cursor-pointer">Cancel</button>
                <button type="submit" disabled={busyAction} className="px-5 py-2.5 rounded-lg bg-[#FFB000] hover:bg-[#F45B0B] text-[#0B1320] hover:text-white font-mono text-xs font-bold uppercase cursor-pointer">{busyAction ? "Savingâ€¦" : "Save Shipping Prices"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Ã¢â€â‚¬Ã¢â€â‚¬ MODAL: Review & Approve Invoice Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ */}
      {reviewPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold">
                Invoice Approval Ã¢â‚¬â€ {reviewPkg.invoice?.invoiceNo}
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
                  Approve Invoice Ã¢â€ â€™ Package Shipped Out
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

      {/* Ã¢â€â‚¬Ã¢â€â‚¬ MODAL: Update Tracking China -> Doorstep Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬Ã¢â€â‚¬ */}
      {trackPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold">
                Update parcel tracking — {trackPkg.trackingNo}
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
                      {p.title}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block">
                <span className="block font-mono text-xs uppercase font-bold text-slate-600 mb-1">
                  Status message *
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
                  Where is the parcel? *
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
                  Message for the customer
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
                  Expected delivery (optional)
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
                  {busyAction ? "Saving..." : "Send update"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
