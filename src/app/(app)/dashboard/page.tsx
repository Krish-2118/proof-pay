import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/server/auth";
import { db } from "@/server/db";
import { JOB_STATUS, MILESTONE_STATUS, inr } from "@/lib/format";
import { ActionButton } from "@/components/app/ActionButton";
import { demoControls } from "@/server/deadlines";
import { resetDemo } from "@/app/actions";

export const metadata: Metadata = { title: "Jobs" };

export default async function Dashboard() {
  const user = await requireUser();
  const jobs = await db.job.findMany({
    where: user.role === "REVIEWER" ? {} : { OR: [{ clientId: user.id }, { freelancerId: user.id }] },
    orderBy: { createdAt: "desc" },
    include: {
      client: true,
      freelancer: true,
      milestones: { orderBy: { position: "asc" }, include: { ledger: true } },
    },
  });

  return (
    <div className="stack" style={{ gap: 24 }}>
      <div className="row-between" style={{ alignItems: "flex-end" }}>
        <div>
          <div className="eyebrow">{user.role === "CLIENT" ? "Jobs you posted" : "Jobs you work on"}</div>
          <h1 className="page-title">Jobs</h1>
        </div>
        {user.role === "CLIENT" && (
          <Link href="/jobs/new" className="btn">
            Post a job
          </Link>
        )}
      </div>

      {jobs.length === 0 && <div className="card">No jobs yet.</div>}

      {jobs.map((job) => {
        const total = job.milestones.reduce((n, m) => n + m.amountPaise, 0);
        const sum = (type: string) => job.milestones.flatMap((m) => m.ledger).reduce((n, l) => n + (l.type === type ? l.amountPaise : 0), 0);
        const released = sum("RELEASED");
        const held = sum("HELD") - released - sum("REFUNDED");
        const js = JOB_STATUS[job.status];
        return (
          <Link key={job.id} href={`/jobs/${job.id}`} className="card" style={{ textDecoration: "none", display: "block" }}>
            <div className="milestone-head">
              <div>
                <span className={`status ${js.tone}`}>{js.label}</span>
                <h2 className="card-title" style={{ marginTop: 10, fontSize: 24 }}>
                  {job.title}
                </h2>
                <div className="mono-xs mute" style={{ marginTop: 4 }}>
                  {job.client.name} → {job.freelancer.name}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="amount">{inr(total)}</div>
                <div className="mono-xs mute">
                  {inr(released)} released · {inr(held)} held
                </div>
              </div>
            </div>
            <div className="seg-grid" style={{ gridTemplateColumns: `repeat(${Math.max(job.milestones.length, 1)}, minmax(0,1fr))`, marginTop: 16 }}>
              {job.milestones.map((m) => {
                const paid = m.ledger.find((l) => l.type === "RELEASED")?.amountPaise ?? 0;
                return (
                  <div key={m.id} style={{ minWidth: 0 }}>
                    <div className="bar" style={{ background: "var(--line)" }}>
                      <div className="bar-fill" style={{ transform: `scaleX(${m.amountPaise ? paid / m.amountPaise : 0})` }} />
                    </div>
                    <div className="mono-xs mute" style={{ marginTop: 6 }}>
                      M{m.position} · {MILESTONE_STATUS[m.status].label}
                    </div>
                  </div>
                );
              })}
            </div>
          </Link>
        );
      })}

      {demoControls() && (
        <div className="muted-box row-between" style={{ alignItems: "center" }}>
          <span className="notice">Demo: delete every job and start again with three shop jobs whose checklists are already signed.</span>
          <ActionButton action={resetDemo} className="btn btn-outline btn-sm" pendingLabel="Resetting…">
            Reset demo data
          </ActionButton>
        </div>
      )}
    </div>
  );
}
