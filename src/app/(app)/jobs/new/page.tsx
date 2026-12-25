import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/auth";
import { db } from "@/server/db";
import { reviewerEnabled } from "@/lib/reviewer";
import { NewJobForm } from "@/components/app/Forms";

export const metadata: Metadata = { title: "Post a job" };

export default async function NewJob() {
  const user = await requireUser();
  if (user.role !== "CLIENT") redirect("/dashboard");
  const freelancers = await db.user.findMany({ where: { role: "FREELANCER" }, select: { id: true, name: true } });
  return (
    <div style={{ maxWidth: 760 }}>
      <div className="eyebrow">New job</div>
      <h1 className="page-title">Describe the job.</h1>
      <p className="lead-sm">Your description becomes milestones with a checklist, and every item gets a price. Nothing is locked until both of you approve it.</p>
      <div className="card" style={{ marginTop: 24 }}>
        <NewJobForm freelancers={freelancers} geminiEnabled={reviewerEnabled()} />
      </div>
    </div>
  );
}
