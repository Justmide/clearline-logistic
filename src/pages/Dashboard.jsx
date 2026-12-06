import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  Package,
  Copy,
  Check,
  Plus,
  MapPin,
  Clock,
  Plane,
  Ship,
  X,
  Loader2,
  FileText,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Edit3,
  CheckCircle2,
  Search,
  Bell,
  Settings,
  MessageCircle,
  Mail,
  Send,
} from "lucide-react";
import {
  getCurrentUser,
  refreshSession,
  logoutUser,
  updateProfile,
} from "../utils/auth";
import { apiFetch, getUploadUrl, lookupUkPostcode } from "../utils/api";
import { getWarehouseAddresses } from "../utils/warehouses";

function RequiredProfile({ user }) {
  const [form, setForm] = useState({ firstName: "", lastName: "", phone: "", line1: "", line2: "", city: "", county: "", postcode: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submit = async (event) => {
    event.preventDefault(); setError(""); setSaving(true);
    try {
      await updateProfile({ name: `${form.firstName} ${form.lastName}`, firstName: form.firstName, lastName: form.lastName, phone: form.phone, address: { line1: form.line1, line2: form.line2, city: form.city, county: form.county, postcode: form.postcode, country: "United Kingdom" } });
      window.location.reload();
    } catch (err) { setError(err.message || "Could not save your details."); setSaving(false); }
  };
  return <main className="min-h-screen bg-[#F4F5F7] px-4 py-14"><div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm"><p className="text-xs uppercase tracking-widest text-[#F45B0B] font-bold">One-time setup</p><h1 className="mt-2 text-2xl font-bold text-[#0B1320]">Complete your UK delivery profile</h1><p className="mt-2 mb-6 text-sm text-slate-600">You can browse the site now. Shipping features unlock after you add these details.</p>{error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}<form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">{[["firstName","First name"],["lastName","Last name"],["phone","Phone number"],["line1","Address line 1"],["line2","Address line 2 (optional)"],["city","Town or city"],["postcode","UK postcode"]].map(([key,label])=><label key={key} className="text-sm font-semibold text-slate-800">{label}<input required={!key.endsWith("2")} autoComplete={key=== "firstName" ? "given-name" : key === "lastName" ? "family-name" : key === "phone" ? "tel" : undefined} maxLength={key==="phone"?32:180} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal" /></label>)}<label className="text-sm font-semibold text-slate-800">Country<select value="United Kingdom" disabled className="mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-100 px-3 py-2.5 font-normal"><option>United Kingdom</option></select></label><div className="sm:col-span-2"><button disabled={saving} className="rounded-xl bg-[#0B1320] px-5 py-3 font-bold text-white disabled:opacity-60">{saving ? "Saving..." : "Save profile and continue"}</button></div></form><p className="mt-5 text-xs text-slate-500">Signed in as {user.email}. Your profile is used for delivery details.</p></div></main>;
}

const STATUS_META = {
  in_review: {
    label: "In Review",
    badge: "bg-amber-50 border-amber-300 text-amber-900",
  },
  incoming_logged: {
    label: "Incoming Logged",
    badge: "bg-slate-100 border-slate-300 text-slate-800",
  },
  received: {
    label: "Received at China Hub",
    badge: "bg-sky-50 border-sky-300 text-sky-800",
  },
  ship_out_requested: {
    label: "Ship Out Requested",
    badge: "bg-amber-50 border-amber-300 text-amber-900",
  },
  pending_payment: {
    label: "Pending Invoice Payment",
    badge: "bg-orange-50 border-orange-300 text-orange-900",
  },
  payment_submitted: {
    label: "Confirmation Uploaded",
    badge: "bg-indigo-50 border-indigo-300 text-indigo-800",
  },
  shipped_out: {
    label: "On the Way",
    badge: "bg-emerald-50 border-emerald-300 text-emerald-800",
  },
  export_customs: {
    label: "Export Customs Cleared",
    badge: "bg-emerald-50 border-emerald-300 text-emerald-800",
  },
  in_transit: {
    label: "In Transit",
    badge: "bg-blue-50 border-blue-300 text-blue-800",
  },
  uk_arrived: {
    label: "Arrived in UK",
    badge: "bg-blue-50 border-blue-300 text-blue-800",
  },
  uk_customs: {
    label: "UK Customs Cleared (DDP)",
    badge: "bg-teal-50 border-teal-300 text-teal-800",
  },
  out_for_delivery: {
    label: "Out for UK Delivery",
    badge: "bg-emerald-50 border-emerald-300 text-emerald-800",
  },
  delivered: {
    label: "Delivered to Doorstep",
    badge: "bg-emerald-100 border-emerald-400 text-emerald-900",
  },
};

const COURIERS = [
  "SF Express",
  "ZTO Express",
  "YTO Express",
  "J&T Express",
  "STO Express",
  "Yunda Express",
  "Cainiao / Factory Direct",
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

export default function DashboardPage() {
  const navigate = useNavigate();
  const [user, setUser] = useState(() => getCurrentUser());
  const [loadingData, setLoadingData] = useState(true);
  const [packages, setPackages] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [errorBanner, setErrorBanner] = useState("");
  const [activePage, setActivePage] = useState("home");
  const [showNotifications, setShowNotifications] = useState(false);
  const [showSupport, setShowSupport] = useState(false);
  const [supportTicketOpen, setSupportTicketOpen] = useState(false);
  const [supportSubject, setSupportSubject] = useState("");
  const [supportMessage, setSupportMessage] = useState("");
  const [trackingQuery, setTrackingQuery] = useState("");

  // A single shared China receiving address.
  const addressChannel = "air";
  const [showWarehouseAddress, setShowWarehouseAddress] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");
  const [warehouseAddresses, setWarehouseAddresses] = useState(() => getWarehouseAddresses(getCurrentUser()?.suiteId));

  // Expanded package timeline map
  const [expandedPkg, setExpandedPkg] = useState({});

  // Incoming tracking modal
  const [showIncomingModal, setShowIncomingModal] = useState(false);
  const [incomingForm, setIncomingForm] = useState({
    carrier: COURIERS[0],
    domesticTracking: "",
    itemDescription: "",
    quantity: "1",
    declaredValueGbp: "",
    preferredChannel: "air",
    notes: "",
  });
  const [submittingIncoming, setSubmittingIncoming] = useState(false);

  // Payment confirmation upload modal
  const [payPkg, setPayPkg] = useState(null);
  const [submittingPay, setSubmittingPay] = useState(false);

  // Edit UK profile / auto-populate address modal
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileForm, setProfileForm] = useState({
    name: "",
    phone: "",
    line1: "",
    line2: "",
    city: "",
    county: "",
    postcode: "",
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [postcodeLookupMsg, setPostcodeLookupMsg] = useState("");

  useEffect(() => {
    const openNotifications = () => setShowNotifications(true);
    const navigateDashboard = (event) => {
      if (["home", "packages", "tracking", "receiving", "settings"].includes(event.detail)) {
        if (event.detail === "receiving") setShowWarehouseAddress(true);
        setActivePage(event.detail);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    };
    window.addEventListener("clearline:open-notifications", openNotifications);
    window.addEventListener("clearline:dashboard-navigate", navigateDashboard);
    return () => {
      window.removeEventListener("clearline:open-notifications", openNotifications);
      window.removeEventListener("clearline:dashboard-navigate", navigateDashboard);
    };
  }, []);

  const loadDashboard = useCallback(async () => {
    try {
      const sessionData = await refreshSession();
      if (!sessionData?.user) {
        navigate("/login", { replace: true });
        return;
      }
      setUser(sessionData.user);
      if (sessionData.warehouses?.air && sessionData.warehouses?.sea) {
        setWarehouseAddresses(sessionData.warehouses);
      }

      if (!sessionData.user.profileComplete && sessionData.user.role !== "admin") {
        setPackages([]);
        setNotifications([]);
        return;
      }

      const pkgData = await apiFetch("/api/packages");
      setPackages(pkgData.packages || []);
      setNotifications(pkgData.notifications || []);
      setErrorBanner("");
    } catch (err) {
      if (err.status === 401) {
        navigate("/login", { replace: true });
        return;
      }
      setErrorBanner(err.message || "Unable to load shipping portal data.");
    } finally {
      setLoadingData(false);
    }
  }, [navigate]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadDashboard();
    });
    return () => {
      active = false;
    };
  }, [loadDashboard]);

  if (!user && loadingData) {
    return (
      <div className="min-h-screen bg-[#F4F5F7] flex items-center justify-center pt-20">
        <Loader2 className="w-6 h-6 animate-spin text-[#0B1320]" />
      </div>
    );
  }
  if (!user) return null;
  if (!user.profileComplete && user.role !== "admin") return <RequiredProfile user={user} />;

  const warehouses = warehouseAddresses;
  const activeWarehouse = warehouses.air;
  const visiblePackages = activePage === "home"
    ? packages.slice(0, 3)
    : activePage === "tracking" && trackingQuery.trim()
      ? packages.filter((pkg) => `${pkg.trackingNo} ${pkg.domesticTracking}`.toLowerCase().includes(trackingQuery.trim().toLowerCase()))
      : packages;

  const copyText = (key, text) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 2200);
  };

  const handleLogout = async () => {
    await logoutUser();
    navigate("/login");
  };

  const openProfileModal = () => {
    const addr = user.address || {};
    setProfileForm({
      name: user.name || "",
      phone: user.phone || "",
      line1: addr.line1 || "",
      line2: addr.line2 || "",
      city: addr.city || "",
      county: addr.county || "",
      postcode: addr.postcode || "",
    });
    setPostcodeLookupMsg("");
    setShowProfileModal(true);
  };

  const handleProfilePostcodeLookup = async () => {
    setPostcodeLookupMsg("");
    try {
      const res = await lookupUkPostcode(profileForm.postcode);
      setProfileForm((prev) => ({
        ...prev,
        postcode: res.postcode,
        city: res.city || prev.city,
        county: res.county || prev.county,
      }));
      setPostcodeLookupMsg(`Found ${res.city}, ${res.postcode}`);
    } catch (err) {
      setPostcodeLookupMsg(err.message);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    setErrorBanner("");
    try {
      const res = await updateProfile({
        name: profileForm.name,
        phone: profileForm.phone,
        address: {
          line1: profileForm.line1,
          line2: profileForm.line2,
          city: profileForm.city,
          county: profileForm.county,
          postcode: profileForm.postcode,
          country: "United Kingdom",
        },
      });
      setUser(res.user);
      setShowProfileModal(false);
    } catch (err) {
      setErrorBanner(err.message || "Failed to update profile.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddIncoming = async (e) => {
    e.preventDefault();
    if (submittingIncoming) return;
    setSubmittingIncoming(true);
    setErrorBanner("");
    try {
      const data = await apiFetch("/api/packages", {
        method: "POST",
        body: JSON.stringify({
          carrier: incomingForm.carrier,
          domesticTracking: incomingForm.domesticTracking.trim(),
          itemDescription: incomingForm.itemDescription.trim(),
          quantity: Number(incomingForm.quantity) || 1,
          declaredValueGbp: incomingForm.declaredValueGbp
            ? Number(incomingForm.declaredValueGbp)
            : null,
          preferredChannel: incomingForm.preferredChannel,
          notes: incomingForm.notes.trim(),
        }),
      });
      setPackages((prev) => [data.package, ...prev]);
      setShowIncomingModal(false);
      setActivePage("packages");
      setIncomingForm({
        carrier: COURIERS[0],
        domesticTracking: "",
        itemDescription: "",
        quantity: "1",
        declaredValueGbp: "",
        preferredChannel: addressChannel,
        notes: "",
      });
      loadDashboard();
    } catch (err) {
      setErrorBanner(err.message || "Could not log incoming tracking number.");
    } finally {
      setSubmittingIncoming(false);
    }
  };

  const handlePaymentUpload = async (e) => {
    e.preventDefault();
    if (!payPkg || submittingPay) return;
    setSubmittingPay(true); setErrorBanner("");
    try {
      const data = await apiFetch(`/api/packages/${payPkg.id}/stripe-simulate`, { method: "POST" });
      setPackages((prev) => prev.map((p) => p.id === data.package.id ? data.package : p));
      setPayPkg(null); loadDashboard();
    } catch (err) { setErrorBanner(err.message || "Simulated payment could not be submitted."); }
    finally { setSubmittingPay(false); }
  };

  const handleSelectShipping = async (pkg, channel) => {
    setSubmittingPay(true); setErrorBanner("");
    try {
      const data = await apiFetch(`/api/packages/${pkg.id}/select-shipping`, { method: "POST", body: JSON.stringify({ channel }) });
      setPackages((prev) => prev.map((item) => item.id === data.package.id ? data.package : item));
      loadDashboard();
    } catch (err) { setErrorBanner(err.message || "Could not prepare the shipping invoice."); }
    finally { setSubmittingPay(false); }
  };

  const ChannelIcon = ({ channel }) => {
    if (channel === "sea") return <Ship className="w-4 h-4 text-[#F45B0B] shrink-0" />;
    return <Plane className="w-4 h-4 text-[#F45B0B] shrink-0" />;
  };

  return (
    <div className="min-h-screen bg-[#F6F8FB] text-[#0B1320] pt-20 sm:pt-24 pb-28 md:pb-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {errorBanner && (
          <div className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
              <span className="font-medium">{errorBanner}</span>
            </div>
            <button onClick={() => setErrorBanner("")} className="p-1 text-red-600 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* â”€â”€ Top Suite Bar â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
        {activePage === "home" && <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:rounded-3xl sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4 shadow-sm">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl bg-[#0B1320] text-[#FFB000] flex items-center justify-center font-mono font-bold text-xs sm:text-sm shrink-0">
              {user.name ? user.name.slice(0, 2).toUpperCase() : "CL"}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-sm sm:text-xl font-extrabold tracking-tight text-[#0B1320] truncate">
                  Welcome back, {user.name?.split(" ")[0] || "there"}
                </h1>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#FFB000] text-[#0B1320] font-mono text-[10px] sm:text-xs font-bold uppercase tracking-wider">
                  {user.suiteId}
                </span>
                {user.role === "admin" && (
                  <button
                    onClick={() => navigate("/admin")}
                    className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#0B1320] text-white font-mono text-[11px] font-bold uppercase cursor-pointer"
                  >
                    Open Admin Console
                  </button>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] sm:mt-1 sm:gap-x-3 sm:text-xs text-slate-600">
                <span className="font-mono truncate max-w-[14rem]">{user.email}</span>
                <button
                  type="button"
                  onClick={openProfileModal}
                  className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-[#F45B0B] hover:underline cursor-pointer"
                >
                  <Edit3 className="w-3 h-3" />
                  Delivery details
                </button>
              </div>
            </div>
          </div>
        </div>}


        {showNotifications && <div className="fixed right-4 top-[72px] z-[60] w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><strong className="text-sm">Shipment notifications</strong><button type="button" onClick={() => setShowNotifications(false)} className="text-xs font-semibold text-slate-500">Close</button></div>
          <div className="max-h-[70vh] overflow-y-auto">{notifications.length === 0 ? <p className="p-4 text-xs text-slate-500">Shipment updates will appear here as parcels move.</p> : notifications.map((notice) => <div key={notice.id} className="border-b border-slate-100 px-4 py-3 text-xs"><div className="flex justify-between gap-2"><strong>{notice.headline}</strong><span className="shrink-0 text-slate-400">{formatDate(notice.createdAt)}</span></div><p className="mt-1 text-slate-500">{notice.trackingNo} | {notice.statusLabel}</p></div>)}</div>
        </div>}

        {/* â”€â”€ Main Grid â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
        {activePage === "home" && <section className="relative isolate overflow-hidden rounded-3xl bg-[#0B1320] px-5 py-6 text-white shadow-sm sm:px-8 sm:py-8">
          <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-16 h-56 w-56 rounded-full border-[28px] border-white/5 sm:-right-2 sm:-top-24 sm:h-72 sm:w-72" />
          <div aria-hidden="true" className="pointer-events-none absolute bottom-0 right-16 h-24 w-24 rounded-full bg-[#F45B0B]/20 blur-2xl" />
          <div className="relative grid gap-6 sm:grid-cols-[1fr_auto] sm:items-center">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-[#FFD166]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#FFD166]" /> Your parcel hub
              </span>
              <h2 className="mt-4 max-w-lg text-xl font-bold leading-tight sm:text-2xl">A smoother way to bring your parcels home.</h2>
              <p className="mt-2 max-w-md text-xs leading-5 text-slate-300 sm:text-sm">Add a parcel, follow its progress, and manage your delivery from one place.</p>
            </div>
            <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.07] px-4 py-3 sm:min-w-56 sm:flex-col sm:items-start sm:gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFB000] text-[#0B1320]"><Package className="h-4 w-4" /></div>
              <div><p className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">Your account</p><p className="mt-0.5 text-sm font-bold">{packages.length} {packages.length === 1 ? "parcel" : "parcels"} on file</p></div>
            </div>
          </div>
        </section>}
        {activePage === "home" && <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[["Get package", "Warehouse address", MapPin, () => { setShowWarehouseAddress(true); setActivePage("receiving"); }], ["Add parcel", "Register a parcel", Plus, () => { setActivePage("add"); setShowIncomingModal(true); }], ["Package history", `${packages.length} parcels`, Package, () => setActivePage("packages")], ["Track", "Find a parcel", Search, () => setActivePage("tracking")]].map(([title, detail, Icon, action]) => <button key={title} type="button" onClick={action} className="min-h-28 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-[#F45B0B]"><Icon className="h-5 w-5 text-[#F45B0B]" /><span className="mt-3 block text-sm font-bold text-[#0B1320]">{title}</span><span className="mt-1 block text-xs text-slate-500">{detail}</span></button>)}
        </section>}
        {activePage === "home" && <section className="grid gap-4 md:grid-cols-2">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><div><h2 className="text-sm font-bold">Recent packages</h2><p className="text-[11px] text-slate-500">Your latest parcel activity</p></div><button type="button" onClick={() => setActivePage("packages")} className="text-xs font-semibold text-[#F45B0B]">View all</button></div>{packages.length === 0 ? <p className="p-4 text-xs text-slate-500">Packages and their status updates will appear here.</p> : packages.slice(0, 4).map((pkg) => <div key={pkg.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 last:border-0"><div className="min-w-0"><p className="truncate text-xs font-bold text-slate-800">{pkg.trackingNo || pkg.domesticTracking}</p><p className="mt-0.5 truncate text-[11px] text-slate-500">{pkg.itemDescription || "Parcel"} / {formatDate(pkg.updatedAt || pkg.createdAt)}</p></div><div className="flex flex-wrap items-center gap-2"><span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">{STATUS_META[pkg.status]?.label || pkg.status}</span>{pkg.status === "received" && pkg.shippingRates && !pkg.invoice && <>{[["air", "Ship by air"], ["sea", "Ship by sea"]].map(([channel, label]) => <button key={channel} type="button" disabled={submittingPay} onClick={() => handleSelectShipping(pkg, channel)} className="rounded-lg bg-[#0B1320] px-2.5 py-1.5 text-[10px] font-bold text-white disabled:opacity-50">{submittingPay ? "Please wait..." : label}</button>)}</>}{pkg.status === "received" && !pkg.shippingRates && <span className="text-[10px] text-slate-500">Shipping rates being prepared</span>}{pkg.status === "pending_payment" && pkg.invoice && <button type="button" onClick={() => setActivePage("packages")} className="rounded-lg bg-[#F45B0B] px-2.5 py-1.5 text-[10px] font-bold text-white">View invoice</button>}</div></div>)}</div>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-100 px-4 py-3"><h2 className="text-sm font-bold">Updates</h2><p className="text-[11px] text-slate-500">Recent messages and parcel changes</p></div>{notifications.length === 0 ? <p className="p-4 text-xs text-slate-500">New parcel updates will appear here.</p> : notifications.slice(0, 4).map((notice) => <div key={notice.id} className="border-b border-slate-100 px-4 py-3 last:border-0"><div className="flex items-center justify-between gap-3"><p className="truncate text-xs font-semibold text-slate-800">{notice.eventType === "admin_message" ? "Message from ClearLine" : notice.headline || "Parcel update"}</p><time className="shrink-0 text-[10px] text-slate-400">{formatDate(notice.createdAt)}</time></div><p className="mt-1 text-[11px] text-slate-500">{notice.eventType === "admin_message" ? notice.subject : `${notice.trackingNo} / ${notice.statusLabel}`}</p></div>)}</div>
        </section>}        {activePage === "settings" && <section className="mx-auto w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-[11px] font-bold uppercase tracking-widest text-[#F45B0B]">Settings</p><h2 className="mt-1 text-lg font-bold">Your account</h2><dl className="mt-4 divide-y divide-slate-100 text-sm"><div className="flex justify-between gap-4 py-3"><dt className="text-slate-500">Name</dt><dd className="text-right font-medium">{user.name}</dd></div><div className="flex justify-between gap-4 py-3"><dt className="text-slate-500">Email</dt><dd className="text-right font-medium">{user.email}</dd></div><div className="flex justify-between gap-4 py-3"><dt className="text-slate-500">Phone</dt><dd className="text-right font-medium">{user.phone || "Not set"}</dd></div><div className="flex justify-between gap-4 py-3"><dt className="text-slate-500">Delivery address</dt><dd className="max-w-[65%] text-right font-medium">{user.address?.line1 ? `${user.address.line1}, ${user.address.city || ""} ${user.address.postcode || ""}` : "Not set"}</dd></div></dl><div className="mt-4 flex gap-2"><button type="button" onClick={openProfileModal} className="rounded-xl bg-[#0B1320] px-4 py-2.5 text-sm font-semibold text-white">Edit details</button><button type="button" onClick={handleLogout} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold">Sign out</button></div></section>}
        {activePage === "tracking" && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-base font-bold">Track a parcel</h2><p className="mt-1 text-xs text-slate-500">Search by ClearLine or incoming tracking number.</p><label className="mt-4 flex items-center gap-2 rounded-xl border border-slate-200 px-3"><Search className="h-4 w-4 text-slate-400" /><input value={trackingQuery} onChange={(event) => setTrackingQuery(event.target.value)} placeholder="Enter a tracking number" className="h-11 w-full text-sm outline-none" /></label></section>}



        {(activePage === "receiving" || activePage === "packages" || activePage === "tracking") && <div className="grid grid-cols-1 gap-6">
          {/* LEFT: China Warehouse Address + Mail Feed */}
          {activePage === "receiving" && <div className="mx-auto w-full max-w-2xl space-y-6" id="address">
            {showWarehouseAddress ? (
            <div className="rounded-3xl bg-white text-[#0B1320] border border-slate-200 overflow-hidden shadow-sm">
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#FFB000]" />
                  <span className="font-mono text-xs uppercase tracking-wider font-bold text-[#0B1320]">
                    China Warehouse Address
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded bg-[#FFF5D9] text-[#825E12] font-mono text-[10px] font-bold uppercase">
                  {user.suiteId}
                </span>
              </div>

              {/* Standardized Address Fields (identical format for Air & Sea) */}
              <div className="p-5 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-bold uppercase text-[#FFB000]">
                    {activeWarehouse.badge}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    Mark: {activeWarehouse.markingCode}
                  </span>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono text-[10px] uppercase text-slate-500">
                      Recipient
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText("recipient", `${activeWarehouse.recipientCn} / ${activeWarehouse.recipientEn}`)
                      }
                      className="font-mono text-[10px] text-[#FFB000] hover:underline cursor-pointer"
                    >
                      {copiedKey === "recipient" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <div className="text-sm font-semibold text-slate-900">
                    {activeWarehouse.recipientCn}{" "}
                    <span className="text-slate-500 font-normal">/ {activeWarehouse.recipientEn}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono text-[10px] uppercase text-slate-500">
                        Phone
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText("phone", activeWarehouse.phone)}
                        className="font-mono text-[10px] text-[#FFB000] hover:underline cursor-pointer"
                      >
                        {copiedKey === "phone" ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <div className="font-mono text-xs text-slate-800">{activeWarehouse.phone}</div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono text-[10px] uppercase text-slate-500">
                      Warehouse address
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText("cn", activeWarehouse.addressCn)}
                      className="font-mono text-[10px] text-[#FFB000] hover:underline cursor-pointer"
                    >
                      {copiedKey === "cn" ? "Copied" : "Copy CN"}
                    </button>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm text-slate-800 leading-relaxed">
                    {activeWarehouse.addressCn}
                  </div>
                </div>

                <div>
                  <div className="font-mono text-[10px] uppercase text-slate-500 mb-1">
                    English Address
                  </div>
                  <div className="text-xs text-slate-700 leading-relaxed">
                    {activeWarehouse.addressEn}
                  </div>
                </div>

                <p className="text-[11px] text-slate-500 leading-relaxed">
                  {activeWarehouse.supplierNote}
                </p>
              </div>

              <button
                type="button"
                onClick={() => copyText("full", activeWarehouse.supplierCopyText)}
                className="w-full px-5 py-3.5 border-t border-slate-100 bg-white hover:bg-[#FFF5D9] text-[#0B1320] font-mono text-xs font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {copiedKey === "full" ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Copied Warehouse Address</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy Warehouse Address</span>
                  </>
                )}
              </button>
            </div>
            ) : (
              <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FFF5D9] text-[#A05A00]">
                  <MapPin className="h-5 w-5" />
                </div>
                <p className="mt-5 text-xs font-bold uppercase tracking-[0.16em] text-[#F45B0B]">Package receiving</p>
                <h2 className="mt-2 text-base font-bold text-[#0B1320]">Get your package address</h2>
                <p className="mt-2 text-sm leading-6 text-slate-600">Your China receiving details stay tucked away until you need to share them with a sender.</p>
                <button type="button" onClick={() => setShowWarehouseAddress(true)} className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B1320] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#F45B0B]">
                  <MapPin className="h-4 w-4" /> Get package
                </button>
              </section>
            )}

          </div>}

          {/* RIGHT: Shipments & Invoices */}
          {(activePage === "packages" || activePage === "tracking") && <div id="packages" className="w-full">
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-[#0B1320]">
                    {activePage === "tracking" ? "Matching parcels" : "Package history"}
                  </h2>
                  <p className="text-[11px] text-slate-500">All parcel status and invoice details</p>
                </div>
                <span className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 font-mono text-xs font-bold text-slate-700">
                  {packages.length} total
                </span>
              </div>

              {loadingData ? (
                <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading shipments...
                </div>
              ) : visiblePackages.length === 0 ? (
                <div className="p-10 text-center">
                  <Package className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                  <h3 className="text-sm font-bold text-slate-800">No incoming parcels logged yet</h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                    {activePage === "tracking" && trackingQuery ? "No parcels match that tracking number." : "Add an incoming parcel to see its progress here."}
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowIncomingModal(true)}
                    className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FFB000] hover:bg-[#F45B0B] text-[#0B1320] hover:text-white font-mono text-xs font-bold uppercase cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add Incoming Tracking #
                  </button>
                </div>
              ) : (
                <ul className="divide-y divide-slate-200">
                  {visiblePackages.map((pkg) => {
                    const meta = STATUS_META[pkg.status] || {
                      label: pkg.status,
                      badge: "bg-slate-100 border-slate-300 text-slate-800",
                    };
                    const isExpanded = Boolean(expandedPkg[pkg.id]);
                    const canSelectShipping = pkg.status === "received" && pkg.shippingRates;
                    const needsPaymentUpload =
                      pkg.status === "pending_payment" && pkg.invoice;

                    return (
                      <li key={pkg.id} className="p-5 sm:p-6 space-y-4">
                        {/* Top row */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <ChannelIcon channel={pkg.invoice?.channel} />
                            <span className="font-mono font-bold text-sm text-[#0B1320]">
                              {pkg.trackingNo}
                            </span>
                            {pkg.invoice?.channel && <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[10px] uppercase font-bold text-slate-600">{pkg.invoice.channel.toUpperCase()}</span>}
                            <span className="font-mono text-xs text-slate-500">
                              CN#: {pkg.domesticTracking}
                            </span>
                          </div>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-mono text-[10px] uppercase font-bold self-start sm:self-auto ${meta.badge}`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-current" />
                            {meta.label}
                          </span>
                        </div>

                        {/* Metadata grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                          <div>
                            <div className="font-mono text-[10px] uppercase text-slate-400">
                              Contents
                            </div>
                            <div className="font-semibold text-slate-800 truncate">
                              {pkg.itemDescription} ({pkg.quantity}x)
                            </div>
                          </div>
                          <div>
                            <div className="font-mono text-[10px] uppercase text-slate-400">
                              Weight
                            </div>
                            <div className="font-mono font-bold text-slate-800">
                              {pkg.weightKg ? `${pkg.weightKg} kg` : "Pending intake"}
                            </div>
                          </div>
                          <div>
                            <div className="font-mono text-[10px] uppercase text-slate-400">
                              UK Destination
                            </div>
                            <div className="font-medium text-slate-700 truncate">
                              {pkg.deliveryAddress?.city
                                ? `${pkg.deliveryAddress.city}, ${pkg.deliveryAddress.postcode}`
                                : "UK Address"}
                            </div>
                          </div>
                          <div className="col-span-2 sm:col-span-1">
                            <div className="font-mono text-[10px] uppercase text-slate-400">
                              ETA
                            </div>
                            <div className="font-mono text-[11px] leading-snug font-bold text-[#825E12] whitespace-normal break-words">
                              {pkg.estimatedDelivery}
                            </div>
                          </div>
                        </div>

                        {/* Latest checkpoint */}
                        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-start gap-2.5">
                          <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                          <div className="text-xs text-slate-700 leading-snug">
                            <span className="font-mono text-[10px] uppercase text-slate-400 block">
                              Latest Movement
                            </span>
                            {pkg.lastLocation}
                          </div>
                        </div>

                        {/* Pending Invoice & Payment Upload Card */}
                        {pkg.invoice && (
                          <div
                            className={`rounded-xl border p-4 space-y-3 ${
                              needsPaymentUpload
                                ? "bg-amber-50/70 border-amber-300"
                                : pkg.invoice.status === "confirmation_uploaded"
                                  ? "bg-indigo-50/60 border-indigo-200"
                                  : "bg-emerald-50/60 border-emerald-200"
                            }`}
                          >
                            <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
                              <div><div className="flex items-center gap-2"><FileText className="h-5 w-5 text-[#F45B0B]" /><span className="text-sm font-extrabold tracking-wide text-[#0B1320]">ClearLine Express</span></div><p className="mt-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">Shipping invoice</p><p className="mt-1 font-mono text-sm font-bold text-slate-900">{pkg.invoice.invoiceNo}</p><p className="mt-1 text-[11px] text-slate-500">Issued {formatDate(pkg.invoice.createdAt)} · Parcel {pkg.trackingNo}</p></div>
                              <div className="sm:text-right"><span className="inline-flex rounded-full bg-white px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-600">{pkg.invoice.status === "confirmation_uploaded" ? "Payment review" : pkg.invoice.status === "paid" ? "Paid" : "Awaiting payment"}</span><p className="mt-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">Amount due</p><p className="mt-0.5 font-mono text-2xl font-extrabold text-[#0B1320]">£{Number(pkg.invoice.totalGbp).toFixed(2)}</p></div>
                            </div>

                            <div className="grid gap-3 sm:grid-cols-2">
                              <div className="rounded-lg border border-slate-200 bg-white/80 p-3"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">From · China warehouse</p><p className="mt-1 text-xs font-semibold text-slate-800">{activeWarehouse.recipientEn} / {activeWarehouse.phone}</p><p className="mt-1 text-[11px] leading-4 text-slate-600">{activeWarehouse.addressEn}</p></div>
                              <div className="rounded-lg border border-slate-200 bg-white/80 p-3"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">To · Your UK address</p><p className="mt-1 text-xs font-semibold text-slate-800">{pkg.deliveryAddress?.recipientName || user.name}</p><p className="mt-1 text-[11px] leading-4 text-slate-600">{[pkg.deliveryAddress?.line1, pkg.deliveryAddress?.line2, pkg.deliveryAddress?.city, pkg.deliveryAddress?.county, pkg.deliveryAddress?.postcode, pkg.deliveryAddress?.country].filter(Boolean).join(", ") || "Update your delivery address in Settings."}</p></div>
                            </div>
                            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white/80">
                              <div className="grid grid-cols-[1fr_auto] gap-3 border-b border-slate-100 bg-slate-50 px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500"><span>Description</span><span>Amount</span></div>
                              <div className="flex justify-between gap-3 px-3 py-2.5 text-xs"><span className="text-slate-700">{pkg.invoice.channel?.toUpperCase()} delivery · {pkg.invoice.weightKg} kg × £{pkg.invoice.ratePerKg}/kg</span><strong>£{Number(pkg.invoice.freightSubtotal ?? pkg.invoice.weightKg * pkg.invoice.ratePerKg).toFixed(2)}</strong></div>
                              {(pkg.invoice.ddpFee || 0) > 0 && <div className="flex justify-between py-2 text-xs"><span className="text-slate-600">Customs and delivery</span><strong>£{Number(pkg.invoice.ddpFee).toFixed(2)}</strong></div>}
                              {(pkg.invoice.extraFee || 0) > 0 && <div className="flex justify-between py-2 text-xs"><span className="text-slate-600">Additional charges</span><strong>£{Number(pkg.invoice.extraFee).toFixed(2)}</strong></div>}
                            </div>

                            {pkg.invoice.rejectionReason && (
                              <div className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                                Previous confirmation rejected: {pkg.invoice.rejectionReason}
                              </div>
                            )}
                            {pkg.invoice.paymentProof?.uploadId && (
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="text-slate-700">
                                  Receipt uploaded: <strong>{pkg.invoice.paymentProof.fileName}</strong>
                                </span>
                                <a
                                  href={getUploadUrl(pkg.invoice.paymentProof.uploadId)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="font-mono text-xs font-bold text-[#F45B0B] hover:underline"
                                >
                                  View Receipt -
                                </a>
                              </div>
                            )}

                            {needsPaymentUpload && (
                              <button
                                type="button"
                                onClick={() => setPayPkg(pkg)}
                                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0B1320] hover:bg-[#F45B0B] text-white font-mono text-xs font-bold uppercase cursor-pointer"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Pay with Stripe (simulated)
                              </button>
                            )}
                          </div>
                        )}

                        {/* Package Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPkg((prev) => ({ ...prev, [pkg.id]: !prev[pkg.id] }))
                            }
                            className="inline-flex items-center gap-1.5 font-mono text-xs font-bold uppercase text-slate-600 hover:text-[#0B1320] cursor-pointer"
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp className="w-4 h-4" />
                                Hide Timeline ({pkg.timeline?.length || 0})
                              </>
                            ) : (
                              <>
                                <ChevronDown className="w-4 h-4" />
                                View Tracking Timeline ({pkg.timeline?.length || 0})
                              </>
                            )}
                          </button>

                          {canSelectShipping && !pkg.invoice && <div className="flex flex-wrap gap-2">
                            {[["air", "Ship Out by Air", Plane], ["sea", "Ship Out by Sea", Ship]].map(([channel, label, Icon]) => <button key={channel} type="button" disabled={submittingPay} onClick={() => handleSelectShipping(pkg, channel)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FFB000] hover:bg-[#F45B0B] text-[#0B1320] hover:text-white font-mono text-xs font-bold uppercase disabled:opacity-50"><Icon className="w-3.5 h-3.5" />{label}</button>)}
                          </div>}
                        </div>

                        {/* Timeline Details */}
                        {isExpanded && pkg.timeline && (
                          <div className="pt-3 border-t border-slate-200 space-y-2.5">
                            {pkg.timeline.map((step, idx) => (
                              <div key={step.id || idx} className="flex items-start gap-3 text-xs">
                                <span
                                  className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${
                                    idx === 0 ? "bg-[#F45B0B]" : "bg-slate-300"
                                  }`}
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-bold text-slate-900">{step.title}</span>
                                    <span className="font-mono text-[10px] text-slate-400">
                                      {formatDate(step.timestamp)}
                                    </span>
                                  </div>
                                  <div className="font-mono text-[11px] text-slate-500">
                                    {step.location}
                                  </div>
                                  {step.note && (
                                    <div className="text-slate-600 mt-0.5">{step.note}</div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>}
        </div>}
      </div>

      {/* â”€â”€ MODAL: Add Incoming Tracking Order Number â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      <div className="fixed bottom-20 right-4 z-50 flex flex-col items-end gap-3">
        {showSupport && <section className="w-[min(20rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><div><p className="text-sm font-bold text-slate-900">ClearLine support</p><p className="text-[11px] text-slate-500">How can we help?</p></div><button type="button" aria-label="Close support" onClick={() => { setShowSupport(false); setSupportTicketOpen(false); }} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button></div>
          {supportTicketOpen ? <form onSubmit={(event) => { event.preventDefault(); const subject = encodeURIComponent(supportSubject.trim() || "Support ticket"); const body = encodeURIComponent(`${supportMessage.trim()}\n\nAccount: ${user.email}\nSuite: ${user.suiteId}`); window.location.href = `mailto:ops@clearlineexpress.com?subject=${subject}&body=${body}`; }} className="space-y-3 p-4">
            <button type="button" onClick={() => setSupportTicketOpen(false)} className="text-xs font-semibold text-slate-500">Back to support options</button><input required value={supportSubject} onChange={(event) => setSupportSubject(event.target.value)} placeholder="Ticket subject" maxLength={120} className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" /><textarea required value={supportMessage} onChange={(event) => setSupportMessage(event.target.value)} placeholder="How can we help?" rows={4} maxLength={2000} className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm" /><button type="submit" className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0B1320] px-3 py-2.5 text-sm font-semibold text-white"><Send className="h-4 w-4" />Email support ticket</button>
          </form> : <div className="space-y-2 p-3"><a href="https://wa.me/447548643563" target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-xl p-3 hover:bg-slate-50"><MessageCircle className="h-4 w-4 text-emerald-600" /><span><strong className="block text-sm">Chat with support</strong><small className="text-xs text-slate-500">Open WhatsApp chat</small></span></a><a href="mailto:ops@clearlineexpress.com" className="flex items-center gap-3 rounded-xl p-3 hover:bg-slate-50"><Mail className="h-4 w-4 text-[#F45B0B]" /><span><strong className="block text-sm">Email support</strong><small className="text-xs text-slate-500">ops@clearlineexpress.com</small></span></a><button type="button" onClick={() => setSupportTicketOpen(true)} className="flex w-full items-center gap-3 rounded-xl p-3 text-left hover:bg-slate-50"><Send className="h-4 w-4 text-slate-600" /><span><strong className="block text-sm">Create a ticket</strong><small className="text-xs text-slate-500">Send details by email</small></span></button></div>}
        </section>}
        <button type="button" aria-label={showSupport ? "Close support" : "Open support"} onClick={() => setShowSupport((open) => !open)} className="flex h-12 w-12 items-center justify-center rounded-full bg-[#0B1320] text-white shadow-lg transition hover:bg-[#F45B0B]">{showSupport ? <X className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}</button>
      </div>



      <nav aria-label="Dashboard navigation" className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-2 pt-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_30px_rgba(15,23,42,0.08)] backdrop-blur md:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5">
          {[ ["Home", "home", Package], ["Packages", "packages", Package], ["Track", "tracking", Search], ["Receive", "receiving", MapPin], ["Settings", "settings", Settings] ].map(([label, page, Icon]) => <button key={page} type="button" onClick={() => { if (page === "receiving") setShowWarehouseAddress(true); setActivePage(page); window.scrollTo({ top: 0, behavior: "smooth" }); }} className={`flex min-h-14 flex-col items-center justify-center gap-1 ${activePage === page ? "text-[#F45B0B]" : "text-slate-500"}`}><Icon className="h-5 w-5" /><span className="text-[10px] font-semibold">{label}</span></button>)}
        </div>
      </nav>

      {showIncomingModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-[#F6F8FB] px-4 py-6 sm:py-10">
          <div className="mx-auto w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold text-slate-800">
                Add parcel
              </span>
              <button
                type="button"
                onClick={() => { setShowIncomingModal(false); setActivePage("home"); }}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddIncoming} className="p-6 space-y-4">
              <label className="block">
                <span className="block text-xs font-mono uppercase font-bold text-slate-600 mb-1">
                  Chinese Domestic Courier
                </span>
                <select
                  value={incomingForm.carrier}
                  onChange={(e) => setIncomingForm({ ...incomingForm, carrier: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  {COURIERS.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="block text-xs font-mono uppercase font-bold text-slate-600 mb-1">
                  Incoming Tracking Order Number *
                </span>
                <input
                  type="text"
                  required
                  value={incomingForm.domesticTracking}
                  onChange={(e) =>
                    setIncomingForm({ ...incomingForm, domesticTracking: e.target.value })
                  }
                  placeholder="e.g. SF18492049102"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm"
                />
              </label>

              <div className="grid grid-cols-1 gap-3">
                <label className="block">
                  <span className="block text-xs font-mono uppercase font-bold text-slate-600 mb-1">
                    Quantity (pcs)
                  </span>
                  <input
                    type="number"
                    min="1"
                    value={incomingForm.quantity}
                    onChange={(e) => setIncomingForm({ ...incomingForm, quantity: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm"
                  />
                </label>
              </div>

              <label className="block">
                <span className="block text-xs font-mono uppercase font-bold text-slate-600 mb-1">
                  Item Description *
                </span>
                <input
                  type="text"
                  required
                  value={incomingForm.itemDescription}
                  onChange={(e) =>
                    setIncomingForm({ ...incomingForm, itemDescription: e.target.value })
                  }
                  placeholder="e.g. 20x USB-C hubs & packaging boxes"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </label>

              <label className="block">
                <span className="block text-xs font-mono uppercase font-bold text-slate-600 mb-1">
                  Declared Value (£ GBP, optional)
                </span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={incomingForm.declaredValueGbp}
                  onChange={(e) =>
                    setIncomingForm({ ...incomingForm, declaredValueGbp: e.target.value })
                  }
                  placeholder="150.00"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm"
                />
              </label>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowIncomingModal(false)}
                  className="px-4 py-2 rounded-lg font-mono text-xs font-bold uppercase text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingIncoming}
                  className="px-5 py-2.5 rounded-lg bg-[#FFB000] hover:bg-[#F45B0B] text-[#0B1320] hover:text-white font-mono text-xs font-bold uppercase flex items-center gap-2 cursor-pointer"
                >
                  {submittingIncoming && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Save Tracking Number
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* â”€â”€ MODAL: Ship Out (Auto-populated UK Address) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {payPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-2xl w-full border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold text-slate-800">
                Review your shipping invoice
              </span>
              <button
                type="button"
                onClick={() => setPayPkg(null)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePaymentUpload} className="space-y-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4"><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">ClearLine Express · Shipping invoice</p><h2 className="mt-1 font-mono text-base font-bold text-slate-900">{payPkg.invoice?.invoiceNo}</h2><p className="mt-1 text-xs text-slate-500">Parcel {payPkg.trackingNo} / {payPkg.invoice?.channel?.toUpperCase()} shipping</p></div><div className="text-right"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total due</p><p className="font-mono text-2xl font-extrabold text-[#0B1320]">£{Number(payPkg.invoice?.totalGbp || 0).toFixed(2)}</p></div></div>
              <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-slate-200 p-3.5"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">From · China warehouse</p><p className="mt-1 text-xs font-semibold text-slate-800">{activeWarehouse.recipientEn} / {activeWarehouse.phone}</p><p className="mt-1 text-[11px] leading-4 text-slate-600">{activeWarehouse.addressEn}</p></div><div className="rounded-xl border border-slate-200 p-3.5"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">To · UK delivery address</p><p className="mt-1 text-xs font-semibold text-slate-800">{payPkg.deliveryAddress?.recipientName || user.name}</p><p className="mt-1 text-[11px] leading-4 text-slate-600">{[payPkg.deliveryAddress?.line1, payPkg.deliveryAddress?.line2, payPkg.deliveryAddress?.city, payPkg.deliveryAddress?.county, payPkg.deliveryAddress?.postcode, payPkg.deliveryAddress?.country].filter(Boolean).join(", ")}</p></div></div>
              <div className="overflow-hidden rounded-xl border border-slate-200"><div className="grid grid-cols-[1fr_auto] gap-3 bg-slate-50 px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500"><span>Charge</span><span>Amount</span></div><div className="flex justify-between gap-3 px-4 py-3 text-xs"><span>{payPkg.invoice?.channel?.toUpperCase()} freight · {payPkg.invoice?.weightKg} kg × £{payPkg.invoice?.ratePerKg}/kg</span><strong>£{Number(payPkg.invoice?.freightSubtotal ?? (payPkg.invoice?.weightKg || 0) * (payPkg.invoice?.ratePerKg || 0)).toFixed(2)}</strong></div>{(payPkg.invoice?.ddpFee || 0) > 0 && <div className="flex justify-between border-t border-slate-100 px-4 py-3 text-xs"><span>Customs and delivery</span><strong>£{Number(payPkg.invoice.ddpFee).toFixed(2)}</strong></div>}{(payPkg.invoice?.extraFee || 0) > 0 && <div className="flex justify-between border-t border-slate-100 px-4 py-3 text-xs"><span>Additional charges</span><strong>£{Number(payPkg.invoice.extraFee).toFixed(2)}</strong></div>}</div>

              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-950">Demo payment only. No card is charged. Confirming this invoice marks the parcel On the Way.</div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setPayPkg(null)}
                  className="px-4 py-2 rounded-lg font-mono text-xs font-bold uppercase text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingPay}
                  className="px-5 py-2.5 rounded-lg bg-[#0B1320] hover:bg-[#F45B0B] text-white font-mono text-xs font-bold uppercase flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {submittingPay ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  Confirm simulated payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* â”€â”€ MODAL: Edit Auto-Populated UK Profile Address â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {showProfileModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold text-slate-800">
                Update UK Delivery Details
              </span>
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveProfile} className="p-6 space-y-3">
              <input
                type="text"
                required
                value={profileForm.name}
                onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                placeholder="Full Name *"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="tel"
                required
                value={profileForm.phone}
                onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                placeholder="UK Phone *"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={profileForm.postcode}
                  onChange={(e) => setProfileForm({ ...profileForm, postcode: e.target.value })}
                  placeholder="UK Postcode *"
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono uppercase text-sm"
                />
                <button
                  type="button"
                  onClick={handleProfilePostcodeLookup}
                  className="px-3 py-2 rounded-xl bg-slate-100 border border-slate-300 font-mono text-xs font-bold uppercase flex items-center gap-1 cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  Lookup
                </button>
              </div>
              {postcodeLookupMsg && (
                <p className="text-xs font-mono text-slate-600">{postcodeLookupMsg}</p>
              )}
              <input
                type="text"
                required
                value={profileForm.line1}
                onChange={(e) => setProfileForm({ ...profileForm, line1: e.target.value })}
                placeholder="Address Line 1 *"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="text"
                value={profileForm.line2}
                onChange={(e) => setProfileForm({ ...profileForm, line2: e.target.value })}
                placeholder="Address Line 2 (Optional)"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="text"
                required
                value={profileForm.city}
                onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })}
                placeholder="City *"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowProfileModal(false)}
                  className="px-4 py-2 rounded-lg font-mono text-xs font-bold uppercase text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-5 py-2.5 rounded-lg bg-[#0B1320] text-white font-mono text-xs font-bold uppercase cursor-pointer"
                >
                  {savingProfile ? "Saving..." : "Save Address"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
