import { z } from "zod";
import { isPage, parseSteps } from "@/lib/steps";

/** Razorpay's smallest payout or refund is ₹1, and any single item may be refunded on its own. */
export const MIN_ITEM_PAISE = 100;

const FILE = /^[\w@.-]+(\/[\w@.-]+)*$/;
export const targetFiles = (target: string) =>
  target
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
export const isSafePath = (p: string) => FILE.test(p) && !p.split("/").some((s) => s === ".." || s === ".");

export const DraftItemSchema = z.object({
  text: z.string().trim().min(3).max(200),
  required: z.boolean(),
  check: z.enum(["TEST", "AI", "BROWSER"]),
  /** TEST: a test name in testCode. AI: comma-separated files Gemini may read. BROWSER: the page to open. */
  target: z.string().trim().min(1).max(200),
  /** AI: one fixed question that can be answered pass, fail or unsure. BROWSER: the steps, one per line. */
  question: z.string().trim().max(1000),
  amountPaise: z.number().int().min(MIN_ITEM_PAISE, "each item must be worth at least ₹1"),
});

export const DraftMilestoneSchema = z.object({
  title: z.string().trim().min(2).max(120),
  deadlineDays: z.number().int().min(1).max(90),
  testCode: z.string().max(40_000),
  items: z.array(DraftItemSchema).min(1).max(12),
});

/** Rules the schema alone can't express. Applied to anything people are about to sign. */
export const SignableMilestoneSchema = DraftMilestoneSchema.superRefine((m, ctx) => {
  m.items.forEach((it, i) => {
    const at = (field: string, message: string) => ctx.addIssue({ code: "custom", path: ["items", i, field], message });
    if (it.check === "TEST") {
      if (!m.testCode.includes(`"${it.target}"`) && !m.testCode.includes(`'${it.target}'`)) at("target", `no test named "${it.target}" in this milestone's tests`);
    } else if (it.check === "BROWSER") {
      if (!isPage(it.target)) at("target", `“${it.text}”: name the page to open, such as / or public/index.html`);
      const { error } = parseSteps(it.question);
      if (error) at("question", `“${it.text}”: ${error}`);
    } else {
      if (it.question.length < 10) at("question", "write the fixed question Gemini should answer");
      const files = targetFiles(it.target);
      if (!files.length || files.length > 5 || !files.every(isSafePath)) at("target", "list 1 to 5 file paths, separated by commas");
    }
  });
});

export type DraftItem = z.infer<typeof DraftItemSchema>;
export type DraftMilestone = z.infer<typeof DraftMilestoneSchema>;

/** A milestone is worth exactly the sum of its items, so the two can never disagree. */
export const milestoneTotal = (m: { items: { amountPaise: number }[] }) => m.items.reduce((n, i) => n + i.amountPaise, 0);

/** Scales item amounts so they add up to exactly `totalPaise`, in whole rupees where possible. */
export function scaleToTotal(milestones: DraftMilestone[], totalPaise: number): DraftMilestone[] {
  const out = structuredClone(milestones);
  const items = out.flatMap((m) => m.items);
  const sum = items.reduce((n, i) => n + i.amountPaise, 0);
  if (!items.length || totalPaise < items.length * MIN_ITEM_PAISE) throw new Error("The budget is too small for this many checklist items");
  if (sum !== totalPaise) {
    for (const i of items) i.amountPaise = Math.max(MIN_ITEM_PAISE, Math.floor(((i.amountPaise / (sum || 1)) * totalPaise) / 100) * 100);
    // Rounding differences go to the biggest items, never below the minimum.
    let diff = totalPaise - items.reduce((n, i) => n + i.amountPaise, 0);
    for (const i of [...items].sort((a, b) => b.amountPaise - a.amountPaise)) {
      const change = Math.max(diff, MIN_ITEM_PAISE - i.amountPaise);
      i.amountPaise += change;
      diff -= change;
      if (diff === 0) break;
    }
  }
  return out;
}
