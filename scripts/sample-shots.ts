/**
 * Opens every bundled sample in the Chrome on this computer and saves the
 * results and screenshots to checks/samples. Run it after changing a sample,
 * its browser steps or checks/browser.cjs:
 *   npm run samples:shots
 * Only ProofPay's own samples go through here, never submitted code.
 */
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { parseSteps, SIZES } from "../src/lib/steps";
import { ORDERING, SAMPLES } from "../src/server/demo/coffee-shop";

async function main() {
  const item = ORDERING.items.find((i) => i.check === "BROWSER")!;
  const { steps, error } = parseSteps(item.question);
  if (error) throw new Error(error);
  const out = path.resolve("checks/samples");
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const dir = await mkdtemp(path.join(tmpdir(), "proofpay-shots-"));
  try {
    const results = [];
    for (const s of SAMPLES) {
      const root = path.join(dir, s.key);
      for (const [name, content] of Object.entries(s.files)) {
        await mkdir(path.dirname(path.join(root, name)), { recursive: true });
        await writeFile(path.join(root, name), content);
      }
      const plan = path.join(dir, "plan.json");
      const seen = path.join(dir, `${s.key}-out`);
      await writeFile(plan, JSON.stringify({ items: [{ id: s.commitSha, page: item.target, steps }] }));
      await promisify(execFile)(process.execPath, ["checks/browser.cjs", plan, seen, "--root", root], { timeout: 60_000 });
      results.push(...(JSON.parse(await readFile(path.join(seen, "browser.json"), "utf8")) as { results: unknown[] }).results);
      for (const { width } of SIZES) await copyFile(path.join(seen, "shots", `${s.commitSha}-${width}.jpg`), path.join(out, `${s.key}-${width}.jpg`));
      console.log(s.key, JSON.stringify(results.at(-1)));
    }
    await writeFile(path.join(out, "browser.json"), JSON.stringify({ results }, null, 1) + "\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exitCode = 1;
});
