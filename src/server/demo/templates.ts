/** Built-in drafts used when Gemini isn't set up or doesn't answer. People edit and sign them either way. */
import { scaleToTotal, type DraftMilestone } from "../contract-types";
import { ORDERING } from "./coffee-shop";

export function draftTemplate(input: { title: string; description: string; budgetPaise: number; milestoneCount: number }): DraftMilestone[] {
  if (input.milestoneCount === 1 && /order|shop|cafe|coffee/i.test(input.title + input.description)) return scaleToTotal([ORDERING], input.budgetPaise);
  const drafts = Array.from({ length: input.milestoneCount }, (_, i): DraftMilestone => ({
    title: `Milestone ${i + 1}`,
    deadlineDays: 7,
    testCode: `test("test_project_loads", async () => {\n  assert.ok(require("../index.js"), "index.js exports nothing");\n});\n`,
    items: [
      { text: "index.js loads without errors", required: true, check: "TEST", target: "test_project_loads", question: "", amountPaise: 80000 },
      { text: "README explains how to run it", required: false, check: "AI", target: "README.md", question: "Does the README explain how to run the project?", amountPaise: 20000 },
    ],
  }));
  return scaleToTotal(drafts, input.budgetPaise);
}

const STOP = new Set("a an the to of and or for with can you please add make it is be in on we our my your this that should also".split(" "));
const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 2 && !STOP.has(w)) ?? [];

/** Without Gemini: count shared words with the locked items, and draft a one-item milestone if nothing matches. */
export function scopeTemplate(request: string, items: { text: string; milestone: string }[]): { inScope: boolean; verdict: string; milestone: DraftMilestone | null } {
  const asked = new Set(words(request));
  const match = items.find((i) => {
    const w = words(i.text);
    return w.filter((x) => asked.has(x)).length / Math.max(1, Math.min(w.length, asked.size)) >= 0.6;
  });
  if (match) return { inScope: true, verdict: `Already covered by "${match.text}".`, milestone: null };
  const short = request.replace(/\s+/g, " ").slice(0, 100);
  return {
    inScope: false,
    verdict: "No locked checklist item covers this, so it needs its own price.",
    milestone: {
      title: `Extra: ${short.slice(0, 80)}`,
      deadlineDays: 7,
      testCode: "",
      items: [{ text: `Delivers: ${short}`, required: true, check: "AI", target: "README.md", question: `Does the README explain how to use this new feature: "${short}"?`, amountPaise: 80000 }],
    },
  };
}
