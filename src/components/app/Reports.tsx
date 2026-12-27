import { ReportsSchema, type Report } from "@/server/checks/types";

const TITLE: Record<Report["kind"], string> = { speed: "Speed", accessibility: "Accessibility", packages: "Known problems in packages", code: "Risky code patterns" };
const STATUS: Record<Report["status"], { label: string; tone: string }> = { GOOD: { label: "Good", tone: "ok" }, LOOK: { label: "Worth a look", tone: "warn" }, UNKNOWN: { label: "Not checked", tone: "" } };

/** Speed, accessibility and security of the newest submission. Nothing here is part of the agreed checklist. */
export function Reports({ saved }: { saved: unknown }) {
  const parsed = ReportsSchema.safeParse({ reports: saved });
  if (!parsed.success || !parsed.data.reports.length) return null;
  return (
    <section className="card stack" aria-labelledby="reports-h" style={{ gap: 6 }}>
      <h2 id="reports-h" className="card-title">
        Extra reports
      </h2>
      <p className="notice" style={{ margin: 0 }}>
        For information only. They aren&apos;t in the agreed checklist, so they never change the payment.
      </p>
      {parsed.data.reports.map((r) => (
        <div key={r.kind} style={{ borderTop: "1px solid var(--line)", paddingTop: 12, marginTop: 6 }}>
          <div className="row-between">
            <span style={{ fontWeight: 600 }}>{TITLE[r.kind]}</span>
            <span className={`status ${STATUS[r.status].tone}`}>{STATUS[r.status].label}</span>
          </div>
          <div style={{ marginTop: 4, overflowWrap: "anywhere" }}>{r.summary}</div>
          {r.details.length > 0 && (
            <details className="disclosure" style={{ marginTop: 6 }}>
              <summary>Details</summary>
              <ul className="notice" style={{ margin: "8px 0 0", paddingLeft: 18, overflowWrap: "anywhere" }}>
                {r.details.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ))}
    </section>
  );
}
