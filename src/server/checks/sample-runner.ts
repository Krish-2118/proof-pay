import "server-only";
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { SIZES } from "@/lib/steps";
import { ORDERING, SAMPLES } from "../demo/coffee-shop";
import { BrowserRunSchema, TestRunSchema, type BrowserRun, type Shot, type TestRun } from "./types";

/**
 * Runs the agreed tests on a bundled demo sample, on this machine.
 *
 * It takes a sample key, not files, so code a freelancer submitted can never
 * get here: that only runs in GitHub Actions. workflow.ts also offers samples
 * only on the unedited demo checklist. As a second layer, the child process gets
 * no environment variables, can read only its own folder, and stops after 20 seconds.
 */
export async function runSample(key: string, testCode: string): Promise<TestRun> {
  const sample = SAMPLES.find((s) => s.key === key);
  if (!sample) throw new Error("Unknown sample");
  const dir = await mkdtemp(path.join(tmpdir(), "proofpay-sample-"));
  try {
    for (const [name, content] of Object.entries({ ...sample.files, ".proofpay/milestone.test.cjs": testCode })) {
      const file = path.join(dir, name);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, content, "utf8");
    }
    const harness = path.join(dir, "harness.cjs");
    const results = path.join(dir, "results.json");
    await copyFile(path.join(process.cwd(), "checks", "harness.cjs"), harness);
    await new Promise<void>((resolve, reject) => {
      const args = ["--permission", `--allow-fs-read=${dir}`, `--allow-fs-write=${results}`, "--max-old-space-size=128", harness, path.join(dir, ".proofpay", "milestone.test.cjs"), results];
      const env = { NODE_ENV: "production", ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {}) } as NodeJS.ProcessEnv;
      execFile(process.execPath, args, { cwd: dir, env, timeout: 20_000, windowsHide: true }, (e) => (e ? reject(e) : resolve()));
    });
    return TestRunSchema.parse(JSON.parse(await readFile(results, "utf8")));
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

type BrowserItem = { id: string; target: string; question: string };
const PREPARED = path.join(process.cwd(), "checks", "samples");
const SAMPLE_ITEM = ORDERING.items.find((i) => i.check === "BROWSER")!;
export const hasPreparedBrowser = (item: { target: string; question: string }) => item.target === SAMPLE_ITEM.target && item.question === SAMPLE_ITEM.question;

/**
 * Browser results for a bundled sample. A web server has no Chrome, so these
 * were made ahead of time with the real runner: `npm run samples:shots`.
 * They're tied to the exact sample, so an old picture is never shown for new code.
 */
export async function preparedBrowser(key: string, items: BrowserItem[]): Promise<{ run: BrowserRun; shots: Shot[] }> {
  const sample = SAMPLES.find((s) => s.key === key);
  const saved = BrowserRunSchema.parse(JSON.parse(await readFile(path.join(PREPARED, "browser.json"), "utf8")));
  const results: BrowserRun["results"] = [];
  const shots: Shot[] = [];
  const found = saved.results.find((r) => r.id === sample?.commitSha);
  for (const item of items) {
    if (!found || !hasPreparedBrowser(item)) continue; // no result counts as unsure
    results.push({ ...found, id: item.id });
    for (const { width } of SIZES) shots.push({ itemId: item.id, width, image: new Uint8Array(await readFile(path.join(PREPARED, `${key}-${width}.jpg`))) });
  }
  return { run: { results }, shots };
}
