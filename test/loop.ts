/** What the loop tests share: the server modules, the three demo people and a fresh signed job. */
for (const k of ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "GEMINI_API_KEY", "GITHUB_CHECKS_REPO", "GITHUB_CHECKS_TOKEN"]) delete process.env[k];

export async function openLoop() {
  if (!process.env.DATABASE_URL) return null; // vitest still runs a skipped describe's body
  const { db } = await import("@/server/db");
  const wf = await import("@/server/workflow");
  const deadlines = await import("@/server/deadlines");
  const payments = await import("@/lib/payments");
  const { ORDERING } = await import("@/server/demo/coffee-shop");
  const u = (email: string) => db.user.findUniqueOrThrow({ where: { email } });
  const [client, freelancer, reviewerUser] = await Promise.all([u("client@proofpay.demo"), u("freelancer@proofpay.demo"), u("reviewer@proofpay.demo")]);

  /** A fresh signed job with one ordering milestone, so every test starts clean. */
  async function milestone(o: { funded?: boolean } = {}) {
    const job = await db.job.create({ data: { title: "Test shop", description: "d", status: "AGREED", clientId: client.id, freelancerId: freelancer.id } });
    const m = await db.milestone.create({
      data: { jobId: job.id, position: 1, title: "Ordering", amountPaise: 400000, status: "AGREED", testCode: ORDERING.testCode, items: { create: ORDERING.items.map((it, i) => ({ ...it, position: i + 1 })) } },
    });
    if (o.funded !== false) await wf.completeSimulatedPayment(client, m.id);
    return m.id;
  }
  const get = (id: string) =>
    db.milestone.findUniqueOrThrow({
      where: { id },
      include: { ledger: true, items: { orderBy: { position: "asc" }, include: { suggestion: true } }, disputes: { orderBy: { createdAt: "asc" }, include: { items: true } }, submissions: { include: { results: { include: { evidence: true } } } }, decisions: { orderBy: { createdAt: "asc" } } },
    });
  const submit = (id: string, key: string) => wf.submitWork(freelancer, id, { kind: "sample", key, note: "" });
  const money = async (id: string) => Object.fromEntries((await get(id)).ledger.map((l) => [l.type, l.amountPaise]));
  /** Item ids in checklist order: order saved ₹1,500, empty cart ₹1,000, mobile ₹800, design ₹700. */
  const itemIds = async (id: string) => (await get(id)).items.map((i) => i.id);
  return { db, wf, deadlines, payments, client, freelancer, reviewerUser, milestone, get, submit, money, itemIds };
}
