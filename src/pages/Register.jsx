import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { UserPlus, Loader2, AlertCircle, ShieldCheck, Eye, EyeOff } from "lucide-react";
import { registerUser, getCurrentUser } from "../utils/auth";
import AuthLayout from "../components/common/AuthLayout";

export default function RegisterPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const existing = getCurrentUser();
    if (existing) navigate(existing.role === "admin" ? "/admin" : "/dashboard", { replace: true });
  }, [navigate]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");
    if (password.length < 8) return setError("Use a password with at least 8 characters.");
    if (password !== confirmPassword) return setError("The passwords do not match.");
    setLoading(true);
    try {
      const result = await registerUser({ email: email.trim(), password });
      navigate(result.user?.role === "admin" ? "/admin" : "/dashboard", { replace: true });
    } catch (err) {
      setError(err.message || "Could not create your account.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout title="Create your account" subtitle="Start with your email and password. Add your UK delivery details after you sign in.">
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="mb-6 inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" /> Secure account setup
          </div>
          {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 flex gap-2"><AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />{error}</div>}
          <label className="block text-sm font-semibold text-slate-800">Email address
            <input required type="email" autoComplete="email" maxLength={180} value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-200 px-4 py-3 font-normal outline-none transition focus:border-[#F45B0B] focus:ring-4 focus:ring-orange-500/10" placeholder="you@example.com" />
          </label>
          <label className="block text-sm font-semibold text-slate-800">Password
            <div className="relative mt-1.5">
              <input required type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={8} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-slate-200 px-4 py-3 pr-12 font-normal outline-none transition focus:border-[#F45B0B] focus:ring-4 focus:ring-orange-500/10" placeholder="At least 8 characters" />
              <button type="button" onClick={() => setShowPassword((show) => !show)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-500 hover:text-[#F45B0B]">
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </label>
          <label className="block text-sm font-semibold text-slate-800">Confirm password
            <div className="relative mt-1.5">
              <input required type={showConfirmPassword ? "text" : "password"} autoComplete="new-password" minLength={8} maxLength={128} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="w-full rounded-xl border border-slate-200 px-4 py-3 pr-12 font-normal outline-none transition focus:border-[#F45B0B] focus:ring-4 focus:ring-orange-500/10" placeholder="Re-enter your password" />
              <button type="button" onClick={() => setShowConfirmPassword((show) => !show)} aria-label={showConfirmPassword ? "Hide confirmation password" : "Show confirmation password"} aria-pressed={showConfirmPassword} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-500 hover:text-[#F45B0B]">
                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </label>
          <button disabled={loading} className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B1320] px-5 py-3.5 font-bold text-white shadow-lg shadow-slate-900/10 transition hover:bg-[#F45B0B] disabled:opacity-60">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}{loading ? "Creating account…" : "Create account"}
          </button>
          <p className="border-t border-slate-100 pt-5 text-center text-sm text-slate-600">Already registered? <Link to="/login" className="font-bold text-[#0B1320] underline decoration-[#FFB000] underline-offset-4">Sign in</Link></p>
        </form>
    </AuthLayout>
  );
}
