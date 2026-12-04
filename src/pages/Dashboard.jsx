import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  Package,
  Copy,
  Check,
  Plus,
  LogOut,
  MapPin,
  Clock,
  Plane,
  Ship,
  Truck,
  X,
  Loader2,
  FileText,
  Mail,
  Send,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Edit3,
  CheckCircle2,
  Search,
} from "lucide-react";
import {
  getCurrentUser,
  refreshSession,
  logoutUser,
  updateProfile,
} from "../utils/auth";
import { apiFetch, getUploadUrl, lookupUkPostcode } from "../utils/api";
import { getWarehouseAddresses, formatUkAddress } from "../utils/warehouses";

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
  return <main className="min-h-screen bg-[#F4F5F7] px-4 py-14"><div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm"><p className="text-xs uppercase tracking-widest text-[#F45B0B] font-bold">One-time setup</p><h1 className="mt-2 text-2xl font-bold text-[#0B1320]">Complete your UK delivery profile</h1><p className="mt-2 mb-6 text-sm text-slate-600">You can browse the site now. Shipping features unlock after you add these details.</p>{error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}<form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">{[["firstName","First name"],["lastName","Last name"],["phone","Phone number"],["line1","Address line 1"],["line2","Address line 2 (optional)"],["city","Town or city"],["postcode","UK postcode"]].map(([key,label])=><label key={key} className="text-sm font-semibold text-slate-800">{label}<input required={!key.endsWith("2")} autoComplete={key=== "firstName" ? "given-name" : key === "lastName" ? "family-name" : key === "phone" ? "tel" : undefined} maxLength={key==="phone"?32:180} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 font-normal" /></label>)}<label className="text-sm font-semibold text-slate-800">Country<select value="United Kingdom" disabled className="mt-1.5 w-full rounded-lg border border-slate-300 bg-slate-100 px-3 py-2.5 font-normal"><option>United Kingdom</option></select></label><div className="sm:col-span-2"><button disabled={saving} className="rounded-xl bg-[#0B1320] px-5 py-3 font-bold text-white disabled:opacity-60">{saving ? "Saving…" : "Save profile and continue"}</button></div></form><p className="mt-5 text-xs text-slate-500">Signed in as {user.email}. Your profile is used for delivery details.</p></div></main>;
}

const STATUS_META = {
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
    label: "Package Shipped Out",
    badge: "bg-emerald-50 border-emerald-300 text-emerald-800",
  },
  export_customs: {
    label: "Export Customs Cleared",
    badge: "bg-emerald-50 border-emerald-300 text-emerald-800",
  },
  in_transit: {
    label: "In Transit (China → UK)",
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
  "SF Express (顺丰速运)",
  "ZTO Express (中通快递)",
  "YTO Express (圆通速递)",
  "J&T Express (极兔速递)",
  "STO Express (申通快递)",
  "Yunda Express (韵达快递)",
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

  // Warehouse address toggle ('air' | 'sea')
  const [addressChannel, setAddressChannel] = useState("air");
  const [copiedKey, setCopiedKey] = useState("");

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

  // Ship Out modal
  const [shipOutPkg, setShipOutPkg] = useState(null);
  const [shipOutForm, setShipOutForm] = useState({
    channel: "air",
    recipientName: "",
    phone: "",
    line1: "",
    line2: "",
    city: "",
    county: "",
    postcode: "",
    notes: "",
  });
  const [submittingShipOut, setSubmittingShipOut] = useState(false);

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

  const loadDashboard = useCallback(async () => {
    try {
      const sessionData = await refreshSession();
      if (!sessionData?.user) {
        navigate("/login", { replace: true });
        return;
      }
      setUser(sessionData.user);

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

  const warehouses = getWarehouseAddresses(user.suiteId);
  const activeWarehouse = warehouses[addressChannel];

  const copyText = (key, text) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 2200);
  };

  const handleLogout = async () => {
    await logoutUser();
    navigate("/login");
  };

  const openShipOutModal = (pkg) => {
    setShipOutPkg(pkg);
    // Auto-populate UK delivery address from user profile (or existing package address)
    const addr = pkg.deliveryAddress?.line1 ? pkg.deliveryAddress : user.address || {};
    setShipOutForm({
      channel: pkg.preferredChannel || "air",
      recipientName: addr.recipientName || user.name || "",
      phone: addr.phone || user.phone || "",
      line1: addr.line1 || "",
      line2: addr.line2 || "",
      city: addr.city || "",
      county: addr.county || "",
      postcode: addr.postcode || "",
      notes: "",
    });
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

  const handleShipOutSubmit = async (e) => {
    e.preventDefault();
    if (!shipOutPkg || submittingShipOut) return;
    setSubmittingShipOut(true);
    setErrorBanner("");
    try {
      const data = await apiFetch(`/api/packages/${shipOutPkg.id}/ship-out`, {
        method: "POST",
        body: JSON.stringify({
          channel: shipOutForm.channel,
          notes: shipOutForm.notes,
          deliveryAddress: {
            recipientName: shipOutForm.recipientName,
            phone: shipOutForm.phone,
            line1: shipOutForm.line1,
            line2: shipOutForm.line2,
            city: shipOutForm.city,
            county: shipOutForm.county,
            postcode: shipOutForm.postcode,
            country: "United Kingdom",
          },
        }),
      });
      setPackages((prev) => prev.map((p) => (p.id === data.package.id ? data.package : p)));
      setShipOutPkg(null);
      loadDashboard();
    } catch (err) {
      setErrorBanner(err.message || "Failed to request ship out.");
    } finally {
      setSubmittingShipOut(false);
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

  const ChannelIcon = ({ channel }) => {
    if (channel === "sea") return <Ship className="w-4 h-4 text-[#F45B0B] shrink-0" />;
    if (channel === "land") return <Truck className="w-4 h-4 text-[#F45B0B] shrink-0" />;
    return <Plane className="w-4 h-4 text-[#F45B0B] shrink-0" />;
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
            <button onClick={() => setErrorBanner("")} className="p-1 text-red-600 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ── Top Suite Bar ─────────────────────────────────────────── */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            <div className="w-12 h-12 rounded-xl bg-[#0B1320] text-[#FFB000] flex items-center justify-center font-mono font-bold text-sm shrink-0">
              {user.name ? user.name.slice(0, 2).toUpperCase() : "CL"}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-extrabold tracking-tight text-[#0B1320] truncate">
                  {user.name}
                </h1>
                <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#FFB000] text-[#0B1320] font-mono text-xs font-bold uppercase tracking-wider">
                  {user.suiteId}
                </span>
                {user.role === "admin" && (
                  <button
                    onClick={() => navigate("/admin")}
                    className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#0B1320] text-white font-mono text-[11px] font-bold uppercase cursor-pointer"
                  >
                    Open Admin Console →
                  </button>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                <span className="font-mono">{user.email}</span>
                <span>·</span>
                <span>{formatUkAddress(user.address) || "No UK delivery address set"}</span>
                <button
                  type="button"
                  onClick={openProfileModal}
                  className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-[#F45B0B] hover:underline cursor-pointer"
                >
                  <Edit3 className="w-3 h-3" />
                  Edit UK Address
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setIncomingForm((f) => ({ ...f, preferredChannel: addressChannel }));
                setShowIncomingModal(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FFB000] hover:bg-[#F45B0B] text-[#0B1320] hover:text-white font-mono text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Incoming Tracking #
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 hover:border-slate-300 bg-white text-slate-700 font-mono text-xs font-bold uppercase cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>

        {/* ── Main Grid ─────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* LEFT: Air & Sea China Warehouse Addresses + Mail Feed */}
          <div className="lg:col-span-5 space-y-6" id="address">
            <div className="rounded-2xl bg-[#0B1320] text-white border border-slate-800 overflow-hidden shadow-sm">
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#FFB000]" />
                  <span className="font-mono text-xs uppercase tracking-wider font-bold text-white">
                    China Warehouse Addresses
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded bg-[#FFB000] text-[#0B1320] font-mono text-[10px] font-bold uppercase">
                  {user.suiteId}
                </span>
              </div>

              {/* Air / Sea Auto-Populate Buttons */}
              <div className="p-4 bg-white/[0.03] border-b border-white/10 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setAddressChannel("air")}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl font-mono text-xs font-bold uppercase transition-all cursor-pointer border ${
                    addressChannel === "air"
                      ? "bg-[#FFB000] text-[#0B1320] border-[#FFB000]"
                      : "bg-white/5 text-white/80 border-white/15 hover:bg-white/10"
                  }`}
                >
                  <Plane className="w-4 h-4" />
                  Air Shipping Address
                </button>
                <button
                  type="button"
                  onClick={() => setAddressChannel("sea")}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl font-mono text-xs font-bold uppercase transition-all cursor-pointer border ${
                    addressChannel === "sea"
                      ? "bg-[#FFB000] text-[#0B1320] border-[#FFB000]"
                      : "bg-white/5 text-white/80 border-white/15 hover:bg-white/10"
                  }`}
                >
                  <Ship className="w-4 h-4" />
                  Sea Shipping Address
                </button>
              </div>

              {/* Standardized Address Fields (identical format for Air & Sea) */}
              <div className="p-5 space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-bold uppercase text-[#FFB000]">
                    {activeWarehouse.badge}
                  </span>
                  <span className="font-mono text-[11px] text-white/60">
                    Mark: {activeWarehouse.markingCode}
                  </span>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono text-[10px] uppercase text-white/45">
                      Recipient · 收件人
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
                  <div className="text-sm font-semibold text-white">
                    {activeWarehouse.recipientCn}{" "}
                    <span className="text-white/55 font-normal">/ {activeWarehouse.recipientEn}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono text-[10px] uppercase text-white/45">
                        Phone · 电话
                      </span>
                      <button
                        type="button"
                        onClick={() => copyText("phone", activeWarehouse.phone)}
                        className="font-mono text-[10px] text-[#FFB000] hover:underline cursor-pointer"
                      >
                        {copiedKey === "phone" ? "Copied" : "Copy"}
                      </button>
                    </div>
                    <div className="font-mono text-xs text-white">{activeWarehouse.phone}</div>
                  </div>
                  <div>
                    <div className="font-mono text-[10px] uppercase text-white/45 mb-1">
                      Postcode · 邮编
                    </div>
                    <div className="font-mono text-xs text-white">{activeWarehouse.postcode}</div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-mono text-[10px] uppercase text-white/45">
                      Chinese Address · 中文地址
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText("cn", activeWarehouse.addressCn)}
                      className="font-mono text-[10px] text-[#FFB000] hover:underline cursor-pointer"
                    >
                      {copiedKey === "cn" ? "Copied" : "Copy CN"}
                    </button>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs text-white/95 leading-relaxed">
                    {activeWarehouse.addressCn}
                  </div>
                </div>

                <div>
                  <div className="font-mono text-[10px] uppercase text-white/45 mb-1">
                    English Address
                  </div>
                  <div className="font-mono text-[11px] text-white/70 leading-relaxed">
                    {activeWarehouse.addressEn}
                  </div>
                </div>

                <p className="text-[11px] text-white/55 leading-relaxed">
                  {activeWarehouse.supplierNote}
                </p>
              </div>

              <button
                type="button"
                onClick={() => copyText("full", activeWarehouse.supplierCopyText)}
                className="w-full px-5 py-3.5 border-t border-white/10 bg-white/[0.04] hover:bg-[#FFB000] text-white hover:text-[#0B1320] font-mono text-xs font-bold uppercase tracking-wider transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {copiedKey === "full" ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Copied {addressChannel.toUpperCase()} Address for Supplier</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>Copy {addressChannel.toUpperCase()} Address for Supplier</span>
                  </>
                )}
              </button>
            </div>

            {/* Consistent Mail / Dispatch Alerts Log */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-[#F45B0B]" />
                  <span className="font-mono text-xs uppercase tracking-wider font-bold text-slate-800">
                    Tracking &amp; Invoice Mail Alerts
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-500">Synced with Admin</span>
              </div>

              {notifications.length === 0 ? (
                <div className="p-5 text-xs text-slate-500">
                  No mail alerts yet. You and Admin will receive matching emails on every parcel milestone.
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                  {notifications.map((n) => (
                    <li key={n.id} className="px-5 py-3.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#0B1320]">{n.trackingNo}</span>
                        <span className="font-mono text-[10px] text-slate-400">
                          {formatDate(n.createdAt)}
                        </span>
                      </div>
                      <div className="font-semibold text-slate-800 mt-0.5">{n.headline}</div>
                      <div className="text-slate-500 mt-0.5 flex items-center justify-between">
                        <span>{n.statusLabel}</span>
                        <span className="font-mono text-[10px] uppercase text-emerald-700">
                          {n.provider === "resend" ? "Emailed" : "Logged"}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* RIGHT: Shipments & Invoices */}
          <div className="lg:col-span-7">
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[#0B1320]">
                    Your China → UK Packages
                  </h2>
                  <p className="font-mono text-[11px] text-slate-500 uppercase">
                    Log incoming tracking numbers, request Ship Out, pay invoices &amp; track to doorstep
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 font-mono text-xs font-bold text-slate-700">
                  {packages.length} total
                </span>
              </div>

              {loadingData ? (
                <div className="p-10 flex items-center justify-center gap-2 text-sm text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading shipments…
                </div>
              ) : packages.length === 0 ? (
                <div className="p-10 text-center">
                  <Package className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                  <h3 className="text-sm font-bold text-slate-800">No incoming parcels logged yet</h3>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                    Copy your Air or Sea China warehouse address, ship from your supplier, and add your incoming tracking order number.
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
                  {packages.map((pkg) => {
                    const meta = STATUS_META[pkg.status] || {
                      label: pkg.status,
                      badge: "bg-slate-100 border-slate-300 text-slate-800",
                    };
                    const isExpanded = Boolean(expandedPkg[pkg.id]);
                    const canRequestShipOut = ["incoming_logged", "received"].includes(pkg.status);
                    const needsPaymentUpload =
                      pkg.status === "pending_payment" && pkg.invoice;

                    return (
                      <li key={pkg.id} className="p-5 sm:p-6 space-y-4">
                        {/* Top row */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <ChannelIcon channel={pkg.invoice?.channel || pkg.preferredChannel} />
                            <span className="font-mono font-bold text-sm text-[#0B1320]">
                              {pkg.trackingNo}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-slate-100 font-mono text-[10px] uppercase font-bold text-slate-600">
                              {(pkg.invoice?.channel || pkg.preferredChannel || "air").toUpperCase()}
                            </span>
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
                          <div>
                            <div className="font-mono text-[10px] uppercase text-slate-400">
                              ETA
                            </div>
                            <div className="font-mono font-bold text-[#825E12] truncate">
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
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <FileText className="w-4 h-4 text-[#F45B0B]" />
                                <span className="font-mono text-xs font-bold uppercase text-[#0B1320]">
                                  Invoice {pkg.invoice.invoiceNo}
                                </span>
                              </div>
                              <div className="font-mono text-base font-extrabold text-[#0B1320]">
                                £{Number(pkg.invoice.totalGbp).toFixed(2)}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono text-slate-700">
                              <div>
                                Weight: <strong>{pkg.invoice.weightKg} kg</strong>
                              </div>
                              <div>
                                Rate: <strong>£{pkg.invoice.ratePerKg}/kg</strong>
                              </div>
                              <div>
                                DDP / Extra:{" "}
                                <strong>
                                  £{Number((pkg.invoice.ddpFee || 0) + (pkg.invoice.extraFee || 0)).toFixed(2)}
                                </strong>
                              </div>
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
                                  View Receipt →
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

                          {canRequestShipOut && (
                            <button
                              type="button"
                              onClick={() => openShipOutModal(pkg)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FFB000] hover:bg-[#F45B0B] text-[#0B1320] hover:text-white font-mono text-xs font-bold uppercase cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              Ship Out
                            </button>
                          )}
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
          </div>
        </div>
      </div>

      {/* ── MODAL: Add Incoming Tracking Order Number ───────────────── */}
      {showIncomingModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold text-slate-800">
                Add Incoming Tracking Order #
              </span>
              <button
                type="button"
                onClick={() => setShowIncomingModal(false)}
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

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="block text-xs font-mono uppercase font-bold text-slate-600 mb-1">
                    Preferred Channel
                  </span>
                  <select
                    value={incomingForm.preferredChannel}
                    onChange={(e) =>
                      setIncomingForm({ ...incomingForm, preferredChannel: e.target.value })
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="air">Air Freight (8–15 days)</option>
                    <option value="sea">Sea Freight (45–70 days)</option>
                    <option value="land">Land Truck (30–50 days)</option>
                  </select>
                </label>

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

      {/* ── MODAL: Ship Out (Auto-populated UK Address) ─────────────── */}
      {shipOutPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold text-slate-800">
                Request Ship Out — {shipOutPkg.trackingNo}
              </span>
              <button
                type="button"
                onClick={() => setShipOutPkg(null)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleShipOutSubmit} className="p-6 space-y-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
                Your saved UK delivery details below are auto-populated. Admin will generate your freight invoice; use the Stripe test simulation to submit a demo payment for review.
              </div>

              <label className="block">
                <span className="block text-xs font-mono uppercase font-bold text-slate-600 mb-1">
                  Shipping Method
                </span>
                <select
                  value={shipOutForm.channel}
                  onChange={(e) => setShipOutForm({ ...shipOutForm, channel: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="air">Air Freight (£14–£18/kg · 8–15 days)</option>
                  <option value="sea">Sea Cargo (£8/kg · 45–70 days)</option>
                  <option value="land">Land Truck (£8/kg · 30–50 days)</option>
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={shipOutForm.recipientName}
                  onChange={(e) =>
                    setShipOutForm({ ...shipOutForm, recipientName: e.target.value })
                  }
                  placeholder="Recipient Name *"
                  className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
                <input
                  type="tel"
                  required
                  value={shipOutForm.phone}
                  onChange={(e) => setShipOutForm({ ...shipOutForm, phone: e.target.value })}
                  placeholder="UK Phone *"
                  className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <input
                type="text"
                required
                value={shipOutForm.line1}
                onChange={(e) => setShipOutForm({ ...shipOutForm, line1: e.target.value })}
                placeholder="Street Address Line 1 *"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={shipOutForm.city}
                  onChange={(e) => setShipOutForm({ ...shipOutForm, city: e.target.value })}
                  placeholder="City / Town *"
                  className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
                <input
                  type="text"
                  required
                  value={shipOutForm.postcode}
                  onChange={(e) => setShipOutForm({ ...shipOutForm, postcode: e.target.value })}
                  placeholder="Postcode *"
                  className="px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono uppercase text-sm"
                />
              </div>

              <input
                type="text"
                value={shipOutForm.notes}
                onChange={(e) => setShipOutForm({ ...shipOutForm, notes: e.target.value })}
                placeholder="Optional repackaging or delivery instructions"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShipOutPkg(null)}
                  className="px-4 py-2 rounded-lg font-mono text-xs font-bold uppercase text-slate-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingShipOut}
                  className="px-5 py-2.5 rounded-lg bg-[#FFB000] hover:bg-[#F45B0B] text-[#0B1320] hover:text-white font-mono text-xs font-bold uppercase flex items-center gap-2 cursor-pointer"
                >
                  {submittingShipOut && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Confirm Ship Out Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: Stripe test payment preview ──────────────────────── */}
      {payPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B1320]/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-xl">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-mono text-xs uppercase font-bold text-slate-800">
                Stripe test payment preview
              </span>
              <button
                type="button"
                onClick={() => setPayPkg(null)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePaymentUpload} className="p-6 space-y-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
                <div>
                  Invoice: <strong className="font-mono">{payPkg.invoice?.invoiceNo}</strong>
                </div>
                <div>
                  Amount Due:{" "}
                  <strong className="font-mono text-sm">
                    £{Number(payPkg.invoice?.totalGbp || 0).toFixed(2)}
                  </strong>
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-950">Demo only: this Stripe placeholder does not open Stripe and will not charge a card. The simulated payment is sent for admin review.</div>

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
                  Simulate test payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL: Edit Auto-Populated UK Profile Address ───────────── */}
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
                  {savingProfile ? "Saving…" : "Save Address"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
