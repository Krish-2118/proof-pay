import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/server/auth";
import { db } from "@/server/db";
import { dateTime, inr } from "@/lib/format";

export const metadata: Metadata = { title: "Review queue" };

/** requireUser() has already read the cookie, so this runs per request. */
const requestTime = async () => new Date();

export default async function ReviewQueue() {
  const user = await requireUser();
  const where = user.role === "REVIEWER" ? {} : { job: { OR: [{ clientId: user.id }, { freelancerId: user.id }] } };
  const [open, recent] = await Promise.all([
    db.milestone.findMany({
      where: { ...where, status: "HUMAN_REVIEW" },
      include: { job: true, disputes: { where: { status: "OPEN" }, include: { openedBy: true, items: { include: { item: true } } }, orderBy: { createdAt: "asc" } } },
      orderBy: { createdAt: "asc" },
    }),
    db.dispute.findMany({
      where: { status: "RESOLVED", milestone: where },
      include: { milestone: { include: { job: true } }, resolvedBy: true },
      orderBy: { resolvedAt: "desc" },
      take: 10,
    }),
  ]);

  const now = await requestTime();
  /** Ready once every claim has a reply, or the time to reply is over. */
  const ready = (m: (typeof open)[number]) => {
    const claims = m.disputes.filter((d) => d.openedById);
    return (claims.length > 0 && claims.every((d) => d.repliedAt)) || !m.replyUntil || m.replyUntil <= now;
  };

  return (
    <div className="stack" style={{ gap: 24 }}>
      <div>
        <div className="eyebrow">A person decides</div>
        <h1 className="page-title">Review queue</h1>
        <p className="lead-sm">Contested payments and results the rules can&apos;t settle wait here. The money stays held until a person decides.</p>
      </div>

      {open.length === 0 && <div className="card notice">Nothing waiting for review.</div>}
      {open.map((m) => (
        <div key={m.id} className="card">
          <div className="milestone-head">
            <div>
              <div className="mono-xs mute">
                {m.job.title} · Milestone {m.position}
              </div>
              <h2 className="card-title" style={{ marginTop: 4 }}>
                {m.title}
              </h2>
              {m.disputes.map((d) => (
                <p key={d.id} className="notice" style={{ margin: "8px 0 0" }}>
                  {d.openedBy ? `Claim by ${d.openedBy.name}` : "Sent here by the payment rules"} · {dateTime(d.createdAt)}: {d.reason}
                  {d.items.length > 0 && !d.serious && ` (${inr(d.items.reduce((n, c) => n + c.item.amountPaise, 0))} in question)`}
                </p>
              ))}
            </div>
            <div style={{ textAlign: "right" }}>
              <span className="chip-accent mono-xs">{inr(m.amountPaise)} held</span>
              <div className="notice" style={{ marginTop: 8 }}>
                {ready(m) ? (m.reviewDueAt ? `Decide by ${dateTime(m.reviewDueAt)}` : "Ready to decide") : `Replies until ${dateTime(m.replyUntil!)}`}
              </div>
              <div style={{ marginTop: 10 }}>
                <Link href={`/jobs/${m.jobId}/milestones/${m.id}`} className="btn btn-sm">
                  {user.role === "REVIEWER" ? "Review" : "View"}
                </Link>
              </div>
            </div>
          </div>
        </div>
      ))}

      {recent.length > 0 && (
        <section className="card">
          <h2 className="card-title">Recently resolved</h2>
          <ul style={{ margin: "12px 0 0", paddingLeft: 18 }}>
            {recent.map((d) => (
              <li key={d.id} className="notice">
                <Link href={`/jobs/${d.milestone.jobId}/milestones/${d.milestoneId}`}>
                  {d.milestone.job.title} · M{d.milestone.position}
                </Link>{" "}
                · {d.resolution ?? "resolved"}
                {d.resolvedBy ? ` · ${d.resolvedBy.name}` : ""}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
