/**
 * Lets accuracy.py ask Gemini through ProofPay's own code, so the test measures
 * the real prompt and the real quote check. Reads samples as JSON, prints one
 * JSON answer per line.
 */
import { createHash } from "node:crypto";

const wait = (seconds: number) => new Promise((r) => setTimeout(r, seconds * 1000));
/** ACCURACY_WAITS is only for the tests: "pause between questions, then each wait when Gemini is busy". */
const [PAUSE, ...BUSY] = (process.env.ACCURACY_WAITS ?? "5,20,40,60").split(",").map(Number);

async function main() {
  // reviewer.ts loads the database module. This address goes nowhere, so the app's data can't be touched.
  process.env.DATABASE_URL = "postgres://none:none@localhost:1/none";
  const { RetryLater, askQuestion, callGemini, reviewerEnabled, reviewerModel } = await import("../src/lib/reviewer");
  const print = (o: object) => process.stdout.write(`${JSON.stringify(o)}\n`);
  // Everything Gemini is told besides the sample, so results made with another prompt aren't reused.
  let sent = "";
  await askQuestion({ question: "?", target: "a.js" }, { "a.js": "" }, async (r) => void (sent = JSON.stringify(r)));
  print({ model: reviewerModel(), prompt: createHash("sha256").update(sent).digest("hex").slice(0, 16) });
  if (process.argv.includes("--model")) return;
  if (!reviewerEnabled()) return print({ stopped: "GEMINI_API_KEY is not set in .env.local" });

  let input = "";
  for await (const part of process.stdin.setEncoding("utf8")) input += part;
  const samples = JSON.parse(input) as { id: string; question: string; target: string; files: Record<string, string> }[];
  for (const [n, s] of samples.entries()) {
    if (n > 0) await wait(PAUSE);
    for (let tries = 0; ; tries++) {
      try {
        const { status, file, line, quote, explanation } = await askQuestion(s, s.files, callGemini);
        print({ id: s.id, status, file, line, quote, explanation });
        break;
      } catch (e) {
        // Busy means ask again later. It never counts as an answer.
        if (!(e instanceof RetryLater) || tries >= BUSY.length) return print({ stopped: (e as Error).message });
        await wait(BUSY[tries]);
      }
    }
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});
