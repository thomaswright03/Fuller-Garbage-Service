import { requireKnocking } from "@/lib/auth";
import { DEFAULT_PITCH, getSetting } from "@/lib/knocking";
import PitchEditor from "@/components/PitchEditor";

export default async function Pitch() {
  const me = await requireKnocking();
  const text = await getSetting("pitch", DEFAULT_PITCH);
  const lines = text.split("\n");
  return (
    <div className="space-y-4">
      <h1 className="h1">Pitch sheet</h1>
      <div className="card space-y-1">
        {lines.map((l, i) => {
          const t = l.trim();
          if (!t) return <div key={i} className="h-2" />;
          if (t === t.toUpperCase() && /[A-Z]/.test(t)) return <h2 key={i} className="h2 text-green-800 pt-2">{t}</h2>;
          return <p key={i} className={t.startsWith("•") ? "pl-3" : ""}>{t}</p>;
        })}
      </div>
      {me.role === "owner" && <PitchEditor text={text} />}
    </div>
  );
}
