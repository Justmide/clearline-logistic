import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { LogIn, ArrowRight, ShieldCheck, AlertCircle, Loader2, Eye, EyeOff } from "lucide-react";
import { loginUser, refreshSession } from "../utils/auth";
import AuthLayout from "../components/common/AuthLayout";

export default function LoginPage() {
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let active = true;
    refreshSession().then((session) => {
      if (active && session?.user) {
        navigate(session.user.role === "admin" ? "/admin" : "/dashboard", { replace: true });
      }
    });
    return () => { active = false; };
  }, [navigate]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");

    if (!identifier.trim() || !password) {
      setError("Please enter your email or Suite ID and password.");
      return;
    }

    setLoading(true);
    try {
      const data = await loginUser(identifier.trim(), password);
      navigate(data.user?.role === "admin" ? "/admin" : "/dashboard", { replace: true });
    } catch (err) {
      setError(err.message || "Unable to sign in. Please check your credentials.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout title="Welcome back" subtitle="Sign in to view your shipments, invoices, and delivery updates.">
          <div className="mb-6 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800">
            <ShieldCheck className="h-3.5 w-3.5" /> Secure client portal
          </div>
          {error && (
            <div role="alert" className="mb-5 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
              <span className="leading-snug font-medium">{error}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <label className="block">
              <span className="block text-sm font-semibold text-slate-800 mb-1.5">
                Email or Suite ID <span className="text-[#F45B0B]">*</span>
              </span>
              <input
                type="text"
                required
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="name@company.co.uk or CL-UK-8842"
                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-base text-slate-900 outline-none transition focus:border-[#F45B0B] focus:ring-4 focus:ring-orange-500/10 sm:text-sm"
              />
            </label>

            <label className="block">
              <span className="block text-sm font-semibold text-slate-800 mb-1.5">
                Password <span className="text-[#F45B0B]">*</span>
              </span>
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 pr-12 text-base text-slate-900 outline-none transition focus:border-[#F45B0B] focus:ring-4 focus:ring-orange-500/10 sm:text-sm"
                />
                <button type="button" onClick={() => setShowPassword((show) => !show)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-500 hover:text-[#F45B0B]">
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="group mt-2 flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0B1320] px-5 py-3.5 text-sm font-bold text-white shadow-lg shadow-slate-900/10 transition hover:bg-[#F45B0B] disabled:opacity-70"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Signing In…</span>
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>Sign In</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
                </>
              )}
            </button>
          </form>

          <div className="mt-7 border-t border-slate-100 pt-5 text-center">
            <p className="text-sm text-slate-600">
              Need a China warehouse suite?{" "}
              <Link
                to="/register"
                className="font-bold text-[#0B1320] hover:text-[#F45B0B] underline underline-offset-4 decoration-[#FFB000] decoration-2 ml-1"
              >
                Create Account →
              </Link>
            </p>
          </div>
    </AuthLayout>
  );
}
