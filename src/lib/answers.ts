/**
 * Checks a reviewer's answer before anyone relies on it. Pure: no Gemini, no
 * database. The quoted code must really be in the file, or the answer becomes unsure.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { targetFiles } from "@/server/contract-types";

const AnswerSchema = z.object({
  status: z.enum(["pass", "fail", "unsure"]),
  file: z.string(),
  line: z.number().int(),
  quote: z.string(),
  explanation: z.string(),
  suggestion: z.string().default(""),
  serious_concern: z.string().default(""),
});
export type RawAnswer = z.input<typeof AnswerSchema>;

export interface Question {
  question: string;
  target: string;
}
export interface CheckedAnswer {
  status: "PASS" | "FAIL" | "UNSURE";
  file: string;
  line: number;
  quote: string;
  explanation: string;
  suggestion: string;
  source: string;
}

export const questionHash = (q: Question) => createHash("sha256").update(JSON.stringify([q.question.trim(), targetFiles(q.target)])).digest("hex");

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** True only if the quoted code is really in that file, within 3 lines of the line given. */
export function quoteIsReal(files: Record<string, string>, a: { file: string; line: number; quote: string }) {
  const quote = squash(a.quote);
  if (quote.replace(/\W/g, "").length < 3 || !Object.hasOwn(files, a.file) || a.line < 1) return false;
  const lines = files[a.file].split("\n");
  const span = a.quote.trim().split("\n").length;
  return squash(lines.slice(Math.max(0, a.line - 4), a.line + 2 + span).join("\n")).includes(quote);
}

/** Turns whatever Gemini said into an answer we can stand behind. Every doubt becomes UNSURE. */
export function checkAnswer(raw: unknown, files: Record<string, string>, source: string): CheckedAnswer {
  const unsure = (explanation: string, a?: z.infer<typeof AnswerSchema>): CheckedAnswer => ({
    status: "UNSURE",
    file: a?.file.slice(0, 200) ?? "",
    line: a?.line ?? 0,
    quote: a?.quote.slice(0, 600) ?? "",
    explanation,
    suggestion: a?.suggestion.slice(0, 600) ?? "",
    source,
  });
  const parsed = AnswerSchema.safeParse(raw);
  if (!parsed.success) return unsure("The reply wasn't in the agreed format, so it counts as unsure.");
  const a = parsed.data;
  if (a.serious_concern.trim()) return unsure(`Needs a person: ${a.serious_concern.trim().slice(0, 400)}`, a);
  if (a.status === "unsure") return unsure(a.explanation.slice(0, 600) || "Gemini could not tell.", a);
  if (!quoteIsReal(files, a)) return unsure(`Gemini said "${a.status}", but the code it quoted isn't at that place in the file. Counted as unsure.`, a);
  return { ...unsure(a.explanation.slice(0, 600), a), status: a.status === "pass" ? "PASS" : "FAIL" };
}

/* ---------------- Suggestions for a reviewer ---------------- */

const SuggestionSchema = z.object({
  verdict: z.enum(["pay", "split", "refund", "unsure"]),
  quote: z.string(),
  explanation: z.string(),
});
export interface CheckedSuggestion {
  verdict: "PAY" | "SPLIT" | "REFUND" | "UNSURE";
  explanation: string;
  quote: string;
  source: string;
}

/** A suggestion counts only if it quotes something that is really in the case. Every doubt becomes UNSURE. */
export function checkSuggestion(raw: unknown, material: string, source: string): CheckedSuggestion {
  const parsed = SuggestionSchema.safeParse(raw);
  if (!parsed.success) return { verdict: "UNSURE", explanation: "The reply wasn't in the agreed format, so there's no suggestion.", quote: "", source };
  const { verdict, quote, explanation } = parsed.data;
  const real = squash(quote).replace(/\W/g, "").length >= 3 && squash(material).includes(squash(quote));
  if (verdict !== "unsure" && !real) return { verdict: "UNSURE", explanation: "Gemini quoted something that isn't in the case, so there's no suggestion.", quote: "", source };
  return { verdict: verdict.toUpperCase() as CheckedSuggestion["verdict"], explanation: explanation.trim().slice(0, 800) || "No explanation given.", quote: real ? quote.trim().slice(0, 600) : "", source };
}
