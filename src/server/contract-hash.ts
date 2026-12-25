import { createHash } from "node:crypto";

interface Hashable {
  title: string;
  deadlineDays: number;
  testCode: string;
  items: { text: string; required: boolean; check: string; target: string; question: string; amountPaise: number }[];
}

/** Fingerprint of everything both sides sign. Change anything and the approvals no longer match. */
export function contractHash(milestones: Hashable[]) {
  const canonical = milestones.map((m) => [m.title, m.deadlineDays, m.testCode, m.items.map((i) => [i.text, i.required, i.check, i.target, i.question, i.amountPaise])]);
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
