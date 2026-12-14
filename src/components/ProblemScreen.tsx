import BrandLogo from "./BrandLogo";

/** A full-page message for when something is wrong: the server can't be reached, or the page doesn't exist. */
export default function ProblemScreen({ title, lines, children }: { title: string; lines: string[]; children?: React.ReactNode }) {
  return (
    <main className="login-bg min-h-dvh flex items-center justify-center p-4">
      <div className="w-full max-w-[400px] text-center page-enter">
        <BrandLogo size={64} className="mx-auto" />
        <h1 className="h1 mt-5">{title}</h1>
        {lines.map((l) => <p key={l} className="muted mt-2">{l}</p>)}
        <div className="mt-6 flex flex-col gap-2">{children}</div>
      </div>
    </main>
  );
}
