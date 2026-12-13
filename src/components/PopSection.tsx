import Icon from "./Icon";

/** One pop-out row on Profile. Uses <details>, so Enter/Space toggle it from the keyboard. */
export default function PopSection({ title, hint, icon, open, children }: { title: string; hint?: string; icon: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details className="pop" open={open}>
      <summary>
        <span className="grid place-items-center h-9 w-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-text)] shrink-0"><Icon name={icon} size={18} /></span>
        <span className="min-w-0">
          <span className="block font-semibold">{title}</span>
          {hint && <span className="block muted truncate">{hint}</span>}
        </span>
      </summary>
      <div className="pop-body space-y-4">{children}</div>
    </details>
  );
}
