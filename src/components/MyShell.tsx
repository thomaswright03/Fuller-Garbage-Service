import BrandLogo from "@/components/BrandLogo";

/** The centered card used by the customer sign-in, forgot-password and set-password pages. */
export default function MyShell({ title, sub, children, foot }: { title: string; sub?: string; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <main className="login-bg min-h-dvh flex items-center justify-center p-4">
      <div className="w-full max-w-[400px] page-enter">
        <div className="text-center mb-7">
          <BrandLogo size={72} className="mx-auto drop-shadow-[0_10px_18px_rgba(21,128,61,.3)]" />
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">The Garbage Service</div>
          <h1 className="h1 mt-2">{title}</h1>
          {sub && <p className="muted mt-1">{sub}</p>}
        </div>
        <div className="card p-6 shadow-[var(--shadow-lg)]">{children}</div>
        {foot && <div className="mt-5 text-center text-sm text-[var(--muted)]">{foot}</div>}
      </div>
    </main>
  );
}
