/**
 * Writes the bundled samples to folders you can push to GitHub as sample repos:
 *   npm run samples:export -- ../proofpay-samples
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { SAMPLES } from "../src/server/demo/coffee-shop";

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error("Say where to write them, for example: npm run samples:export -- ../proofpay-samples");
  for (const s of SAMPLES) {
    const dir = path.resolve(out, s.key);
    if (existsSync(dir)) {
      console.log(`Skipped ${dir}: it already exists`);
      continue;
    }
    for (const [name, content] of Object.entries(s.files)) {
      await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
      await writeFile(path.join(dir, name), content);
    }
    console.log(`Wrote ${dir}`);
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});
