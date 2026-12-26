/**
 * The steps of a browser check, written so a client can read what they sign:
 *
 *   fits the screen
 *   see "Place order"
 *   type "Asha" into "Name"
 *   click "Place order"
 *   see "Thank you"
 *   don't see "Error"
 *   open "/cart"
 *
 * Pure. checks/browser.cjs carries the parsed steps out, so no code from the
 * checklist runs next to the results.
 */
export type Step =
  | { do: "fits" }
  | { do: "see" | "gone" | "click"; text: string }
  | { do: "type"; text: string; into: string }
  | { do: "open"; page: string };

export const SIZES = [
  { name: "Phone", width: 375 },
  { name: "Tablet", width: 768 },
  { name: "Laptop", width: 1440 },
] as const;
export const MAX_STEPS = 15;

/** A path on the site, such as / or public/index.html. */
export const isPage = (p: string) => /^[\w@./-]{1,200}$/.test(p) && !p.includes("//") && !p.split("/").some((s) => s === ".." || s === ".");

const Q = `["“”]([^"“”]{1,100})["“”]`;
const RULES: [RegExp, (m: RegExpExecArray) => Step][] = [
  [/^fits(?: the)?(?: screen)?$/i, () => ({ do: "fits" })],
  [new RegExp(`^see ${Q}$`, "i"), (m) => ({ do: "see", text: m[1].trim() })],
  [new RegExp(`^(?:don['’]t|do not) see ${Q}$`, "i"), (m) => ({ do: "gone", text: m[1].trim() })],
  [new RegExp(`^click ${Q}$`, "i"), (m) => ({ do: "click", text: m[1].trim() })],
  [new RegExp(`^type ${Q} into ${Q}$`, "i"), (m) => ({ do: "type", text: m[1], into: m[2].trim() })],
  [new RegExp(`^open ${Q}$`, "i"), (m) => ({ do: "open", page: m[1].trim() })],
];

export function parseSteps(text: string): { steps: Step[]; error: string } {
  const lines = text.split("\n").map((l) => l.trim().replace(/\.$/, "")).filter(Boolean);
  const steps: Step[] = [];
  const bad = (error: string) => ({ steps: [], error });
  for (const line of lines) {
    const rule = RULES.find(([re]) => re.test(line));
    const step = rule?.[1](rule[0].exec(line)!);
    if (!step || ("text" in step && !step.text)) return bad(`“${line.slice(0, 60)}” isn't a step. Try: see "Place order"`);
    if (step.do === "open" && !isPage(step.page)) return bad(`“${step.page}” isn't a page on the site`);
    steps.push(step);
  }
  if (!steps.length) return bad("write at least one step, such as: fits the screen");
  if (steps.length > MAX_STEPS) return bad(`use at most ${MAX_STEPS} steps`);
  // Opening, clicking and typing prove nothing on their own.
  if (!steps.some((s) => s.do === "fits" || s.do === "see" || s.do === "gone")) return bad('say what should be there, such as: see "Thank you"');
  return { steps, error: "" };
}
