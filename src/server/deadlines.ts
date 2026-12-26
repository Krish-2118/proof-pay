import "server-only";
import { db } from "./db";
import type { SessionUser } from "./auth";
import { fail, milestoneFor } from "./access";
import { collectChecks, decideMilestone, settle } from "./workflow";
import { isReady, keepOriginalDecision, suggestIfReady } from "./claims";
import { RetryLater, reviewerEnabled } from "@/lib/reviewer";
import type { Prisma } from "@/generated/prisma/client";

/** A claim against a money decision the rules had already made, with nothing serious reported. */
const CLAIMED: Prisma.MilestoneWhereInput = {
  status: "HUMAN_REVIEW",
  disputes: { some: { openedById: { not: null } }, none: { serious: true } },
  decisions: { some: { decidedBy: "rules", action: { in: ["RELEASE", "PARTIAL"] } } },
};

/** Does whatever time has made due. One stuck milestone never blocks the others. */
export async function processDeadlines(onlyMilestoneId?: string, now = new Date()) {
  const due = await db.milestone.findMany({
    where: {
      id: onlyMilestoneId,
      settledAt: null,
      OR: [
        { settleStartedAt: { not: null } },
        { status: { in: ["FUNDED", "FIX_NEEDED"] }, deadlineAt: { lte: now } },
        { status: "CLIENT_REVIEW", reviewEndsAt: { lte: now } },
        { status: "CHECKING" },
        { ...CLAIMED, reviewDueAt: { lte: now } },
      ],
    },
    include: { decisions: { orderBy: { createdAt: "desc" }, take: 1 }, submissions: { orderBy: { round: "desc" }, take: 1 } },
    take: 50,
  });
  const done: string[] = [];
  const errors: { milestoneId: string; error: string }[] = [];
  for (const m of due) {
    try {
      if (m.settleStartedAt) await settle(m.id, null, null);
      else if (m.status === "CHECKING") {
        if (!m.submissions[0] || (await collectChecks(m.submissions[0].id, now)) === "waiting") continue;
      } else if (m.status === "CLIENT_REVIEW") await settle(m.id, m.decisions[0]?.id ?? null, "CLIENT_REVIEW");
      else if (m.status === "HUMAN_REVIEW") await keepOriginalDecision(m.id, now);
      else await decideMilestone(m.id, { from: m.status, now });
      done.push(m.id);
    } catch (e) {
      errors.push({ milestoneId: m.id, error: (e as Error).message });
    }
  }
  return { done, errors };
}

/** Fills in suggestions that are missing, for example because Gemini was busy. They're only advice, so that's no error. */
export async function suggestMissing(now = new Date()) {
  if (!reviewerEnabled()) return 0;
  const open = await db.milestone.findMany({ where: { status: "HUMAN_REVIEW", settleStartedAt: null }, select: { id: true }, orderBy: { reviewDueAt: "asc" }, take: 50 });
  let saved = 0;
  for (const m of open) {
    try {
      saved += await suggestIfReady(m.id, now);
    } catch (e) {
      if (e instanceof RetryLater) break; // try again on the next run
      console.error("[deadlines] suggestion failed", e);
    }
  }
  return saved;
}

export const demoControls = () => process.env.ALLOW_DEMO_RESET !== "false";

/** Demo button: pretend the current wait is over, then run the normal job. */
export async function skipWait(user: SessionUser, milestoneId: string) {
  if (!demoControls()) fail("Demo controls are off on this server");
  const { milestone: m } = await milestoneFor(milestoneId, user, ["CLIENT", "FREELANCER", "REVIEWER"]);
  const past = new Date(Date.now() - 1000);
  const only = { id: milestoneId, status: m.status };
  if (m.status === "CLIENT_REVIEW") await db.milestone.updateMany({ where: only, data: { reviewEndsAt: past } });
  else if (m.status === "FUNDED" || m.status === "FIX_NEEDED") await db.milestone.updateMany({ where: only, data: { deadlineAt: past } });
  else if (m.status === "HUMAN_REVIEW" && !(await isReady(milestoneId))) await db.milestone.updateMany({ where: only, data: { replyUntil: past } });
  else if (m.status === "HUMAN_REVIEW" && (await db.milestone.count({ where: { id: milestoneId, ...CLAIMED } }))) await db.milestone.updateMany({ where: only, data: { reviewDueAt: past } });
  else fail("Nothing to skip right now");
  const { errors } = await processDeadlines(milestoneId);
  if (errors.length) fail(errors[0].error);
}
