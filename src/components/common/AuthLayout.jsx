import { ArrowRight, ShieldCheck } from "lucide-react";
import logo from "../../assets/logo.jpeg";

export default function AuthLayout({ title, subtitle, children }) {
  return (
    <main className="relative min-h-screen overflow-hidden bg-white px-4 py-10 text-slate-900 sm:px-6 sm:py-14">
      <div aria-hidden="true" className="pointer-events-none absolute -right-40 -top-48 h-[28rem] w-[28rem] rounded-full bg-[#FFB000]/10 blur-[100px]" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-52 -left-44 h-[28rem] w-[28rem] rounded-full bg-[#F45B0B]/[0.07] blur-[110px]" />

      <div className="relative mx-auto grid min-h-[min(780px,calc(100vh-5rem))] w-full max-w-5xl grid-cols-1 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_28px_90px_-48px_rgba(11,19,32,0.28)] sm:rounded-[2rem] lg:grid-cols-[0.92fr_1.08fr]">
        <aside className="relative hidden flex-col justify-between overflow-hidden bg-[#F8FAFC] p-10 lg:flex xl:p-14">
          <div aria-hidden="true" className="absolute -right-20 top-28 h-64 w-64 rounded-full border border-[#FFB000]/20" />
          <div aria-hidden="true" className="absolute -right-8 top-40 h-40 w-40 rounded-full border border-[#F45B0B]/15" />
          <div>
            <Brand />
            <p className="mt-20 text-xs font-bold uppercase tracking-[0.2em] text-[#F45B0B]">China to UK, made simple</p>
            <p className="mt-4 max-w-sm text-4xl font-bold leading-[1.08] tracking-tight text-[#0B1320]">Your parcels are on their way.</p>
            <p className="mt-5 max-w-sm text-sm leading-6 text-slate-600">Manage incoming packages, follow each shipment, and keep your delivery details in one place.</p>
          </div>

          <div className="relative rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <RouteStop label="CHINA" place="Warehouse" />
              <div className="flex flex-1 items-center px-1 text-[#F45B0B]">
                <span className="h-px flex-1 bg-gradient-to-r from-[#FFB000] to-[#F45B0B]" />
                <ArrowRight className="-ml-1 h-4 w-4" />
              </div>
              <RouteStop label="UNITED KINGDOM" place="Your doorstep" />
            </div>
            <div className="mt-5 flex items-center gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 text-emerald-600" /> Secure client access
            </div>
          </div>
        </aside>

        <section className="flex items-center px-6 py-10 sm:px-12 lg:px-14 xl:px-16">
          <div className="mx-auto w-full max-w-md">
            <div className="mb-10 lg:hidden"><Brand /></div>
            <div className="mb-8">
              <h1 className="text-3xl font-bold tracking-tight text-[#0B1320]">{title}</h1>
              <p className="mt-2 text-sm leading-6 text-slate-600">{subtitle}</p>
            </div>
            {children}
            <p className="mt-8 text-center text-xs text-slate-400">ClearLine Express <span className="mx-1.5">·</span> China to UK delivery</p>
          </div>
        </section>
      </div>
    </main>
  );
}

function Brand() {
  return (
    <img src={logo} alt="ClearLine Express Logistics" className="h-auto w-40 max-w-full object-contain lg:w-44" />
  );
}

function RouteStop({ label, place }) {
  return (
    <div className="min-w-0">
      <span className="block truncate text-[9px] font-bold tracking-[0.16em] text-slate-400">{label}</span>
      <span className="mt-1 block truncate text-sm font-bold text-[#0B1320]">{place}</span>
    </div>
  );
}
