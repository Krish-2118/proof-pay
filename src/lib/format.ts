/** Money is stored in paise and turned into rupees only here. */
export const inr = (paise: number) =>
  "₹" + (paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });

export const dateTime = (d: Date | string) =>
  new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST";

type Tone = "ok" | "warn" | "bad" | "info" | "";

export const MILESTONE_STATUS: Record<string, { label: string; tone: Tone; step: number }> = {
  DRAFT: { label: "Draft", tone: "", step: 0 },
  AGREED: { label: "Waiting for payment", tone: "warn", step: 1 },
  FUNDED: { label: "Money held", tone: "info", step: 2 },
  CHECKING: { label: "Checking", tone: "info", step: 3 },
  FIX_NEEDED: { label: "Fix needed", tone: "bad", step: 3 },
  CLIENT_REVIEW: { label: "3-day review", tone: "info", step: 4 },
  HUMAN_REVIEW: { label: "With a reviewer", tone: "warn", step: 4 },
  SETTLED: { label: "Settled", tone: "ok", step: 5 },
};

export const JOB_STATUS: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: "Checklist draft", tone: "warn" },
  AGREED: { label: "Checklist locked", tone: "info" },
  COMPLETE: { label: "Complete", tone: "ok" },
};

export const ACTION: Record<string, { label: string; tone: Tone }> = {
  RELEASE: { label: "Full release", tone: "ok" },
  PARTIAL: { label: "Partial release", tone: "ok" },
  REFUND: { label: "Full refund", tone: "bad" },
  FIX_NEEDED: { label: "Fix needed", tone: "warn" },
  HUMAN_REVIEW: { label: "A person decides", tone: "warn" },
};

/** How a checklist item is checked, in words. */
export const checkedBy = (i: { check: string; target: string; question: string }) =>
  i.check === "TEST" ? `Test: ${i.target}` : i.check === "BROWSER" ? `Browser, ${i.target}: ${i.question.split("\n").filter(Boolean).join(", ")}` : `Gemini: ${i.question}`;
