/**
 * Demo seed, shared by `prisma db seed` and the in-app "Reset demo" button.
 * Free of "server-only" imports so tsx can run it from the CLI.
 */
import type { PrismaClient } from "@/generated/prisma/client";
import { contractHash } from "./contract-hash";
import { milestoneTotal } from "./contract-types";
import { DEMO_JOBS, ORDERING, SAMPLES, type Sample } from "./demo/coffee-shop";
import { checkAnswer, questionHash } from "@/lib/answers";

export const DEMO_USERS = [
  { email: "client@proofpay.demo", name: "Dana Client", role: "CLIENT" as const },
  { email: "freelancer@proofpay.demo", name: "Sam Freelancer", role: "FREELANCER" as const },
  { email: "reviewer@proofpay.demo", name: "Riley Reviewer", role: "REVIEWER" as const },
];

export async function seedDemo(db: PrismaClient) {
  // Everything else hangs off Job and is removed with it.
  await db.job.deleteMany();
  await db.paymentCall.deleteMany({ where: { milestoneId: null } });

  const [client, freelancer] = await Promise.all(DEMO_USERS.map((u) => db.user.upsert({ where: { email: u.email }, update: { name: u.name, role: u.role }, create: u })));

  // Three identical jobs, so different outcomes can be shown side by side.
  const jobIds: string[] = [];
  for (const j of [...DEMO_JOBS].reverse()) {
    const job = await db.job.create({
      data: {
        ...j,
        clientId: client.id,
        freelancerId: freelancer.id,
        status: "AGREED",
        milestones: {
          create: {
            position: 1,
            title: ORDERING.title,
            deadlineDays: ORDERING.deadlineDays,
            testCode: ORDERING.testCode,
            amountPaise: milestoneTotal(ORDERING),
            status: "AGREED",
            items: { create: ORDERING.items.map((it, i) => ({ ...it, position: i + 1 })) },
          },
        },
      },
    });
    const hash = contractHash([ORDERING]);
    await db.approval.createMany({
      data: [
        { jobId: job.id, userId: client.id, role: "CLIENT", contractHash: hash },
        { jobId: job.id, userId: freelancer.id, role: "FREELANCER", contractHash: hash },
      ],
    });
    jobIds.unshift(job.id);
  }

  // Saved answers for the sample commits. They go through the same quote check as Gemini's.
  for (const s of SAMPLES) await savePreparedAnswer(db, s);
  return { jobIds };
}

/** Lets a sample work without a Gemini key, and lets the invented quote be shown on purpose. */
export async function savePreparedAnswer(db: PrismaClient, s: Sample) {
  const key = { commitSha: s.commitSha, questionHash: questionHash(ORDERING.items.find((i) => i.check === "AI")!) };
  const answer = checkAnswer(s.answer, s.files, "prepared");
  await db.reviewerAnswer.upsert({ where: { commitSha_questionHash: key }, create: { ...key, ...answer }, update: answer });
}
