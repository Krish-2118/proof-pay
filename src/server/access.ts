import "server-only";
import { db } from "./db";
import type { SessionUser } from "./auth";

/** A problem to show the user, not a bug. */
export class WorkflowError extends Error {}
export function fail(message: string): never {
  throw new WorkflowError(message);
}

export const DAY = 86_400_000;

export type Party = "CLIENT" | "FREELANCER" | "REVIEWER";

export function partyOf(job: { clientId: string; freelancerId: string }, user: SessionUser): Party | null {
  if (user.id === job.clientId) return "CLIENT";
  if (user.id === job.freelancerId) return "FREELANCER";
  return user.role === "REVIEWER" ? "REVIEWER" : null;
}

export function assertParty(job: { clientId: string; freelancerId: string }, user: SessionUser, allowed: Party[]) {
  const party = partyOf(job, user);
  if (!party || !allowed.includes(party)) fail("You are not allowed to do that here");
  return party;
}

export async function jobFor(jobId: string, user: SessionUser, allowed: Party[]) {
  const job = (await db.job.findUnique({ where: { id: jobId } })) ?? fail("Job not found");
  return { job, party: assertParty(job, user, allowed) };
}

export async function milestoneFor(milestoneId: string, user: SessionUser, allowed: Party[]) {
  const milestone = (await db.milestone.findUnique({ where: { id: milestoneId }, include: { job: true } })) ?? fail("Milestone not found");
  return { milestone, party: assertParty(milestone.job, user, allowed) };
}
