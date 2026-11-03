import type { ReactNode } from "react";
import type { Readiness } from "@/lib/validation";

export function ReadinessPanel({ readiness, children }: { readiness: Readiness; children?: ReactNode }) {
  return (
    <aside className="rail" aria-label="Readiness">
      <div className="rail-card">
        <h2>{readiness.ready ? "Ready for review" : "Ready to publish?"}</h2>
        {readiness.groups.map((g) => {
          const done = g.checks.filter((c) => c.ok).length;
          return (
            <div className="dest" key={g.name}>
              <div className="dest-head">
                <h3>{g.name}</h3>
                <span className="count">
                  {done} of {g.checks.length}
                </span>
              </div>
              <div className="meter" role="progressbar" aria-label={`${g.name} readiness`} aria-valuemin={0} aria-valuemax={g.checks.length} aria-valuenow={done}>
                <i style={{ width: `${Math.round((done / g.checks.length) * 100)}%` }} />
              </div>
              <ul>
                {g.checks.map((c) => (
                  <li key={c.label} className={c.ok ? (c.warn ? "warn" : "ok") : undefined}>
                    <span className="sr">{c.ok ? (c.warn ? "Done, with a warning: " : "Done: ") : "To do: "}</span>
                    {c.label}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        <div className="rail-actions">{children}</div>
      </div>
    </aside>
  );
}
