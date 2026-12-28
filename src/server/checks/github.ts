import "server-only";
import { strFromU8, unzipSync } from "fflate";
import { isSafePath } from "../contract-types";
import { parseSteps, SIZES } from "@/lib/steps";
import { BrowserRunSchema, mergeRuns, ReportsSchema, TestRunSchema, type BrowserRun, type FinishedRun, type Report, type Shot, type TestRun } from "./types";

/**
 * Freelancer submissions are checked in GitHub Actions, never in this app.
 * ProofPay starts .github/workflows/check.yml and later reads the results
 * artifact itself, so nobody can send in results of their own.
 */

const API = "https://api.github.com";
const MAX_FILE = 200_000;

export class GithubError extends Error {}

export const githubEnabled = () => Boolean(process.env.GITHUB_CHECKS_REPO && process.env.GITHUB_CHECKS_TOKEN);

async function gh(path: string, init: RequestInit = {}) {
  const token = process.env.GITHUB_CHECKS_TOKEN;
  try {
    return await fetch(API + path, {
      ...init,
      headers: { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new GithubError(`GitHub did not answer: ${String(e)}`);
  }
}

export function parseRepoUrl(url: string) {
  const m = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(url.trim());
  return m && !/^\.+$/.test(m[2]) ? `${m[1]}/${m[2]}` : null;
}

/** Turns a commit, tag or branch into the one exact commit hash we check and save. */
export async function resolveCommit(repo: string, ref: string) {
  const res = await gh(`/repos/${repo}/commits/${encodeURIComponent(ref)}`);
  if (res.status === 404 || res.status === 422) throw new GithubError("That commit wasn't found. The repo must be public.");
  if (!res.ok) throw new GithubError(`GitHub answered HTTP ${res.status}`);
  const { sha } = (await res.json()) as { sha: string };
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new GithubError("GitHub returned an unexpected commit hash");
  return sha;
}

type Checkable = { id: string; check: string; target: string; question: string };

/** Tests, browser checks and reports run as separate jobs on separate machines. A job with nothing to do is skipped. */
export async function startRun(p: { submissionId: string; repo: string; commit: string; testCode: string; items: Checkable[]; reports?: boolean }) {
  // Imported here because it needs a database, and the rest of this file is tested without one.
  const { limitMessage, spend } = await import("../limits");
  if (!(await spend("github"))) throw new GithubError(`${limitMessage("GitHub checks")} The bundled samples still work.`);
  const b64 = (text: string) => Buffer.from(text).toString("base64");
  const browser = p.items.filter((i) => i.check === "BROWSER").map((i) => ({ id: i.id, page: i.target, steps: parseSteps(i.question).steps }));
  const res = await gh(`/repos/${process.env.GITHUB_CHECKS_REPO}/actions/workflows/check.yml/dispatches`, {
    method: "POST",
    body: JSON.stringify({
      ref: process.env.GITHUB_CHECKS_REF || "main",
      return_run_details: true,
      inputs: {
        submission_id: p.submissionId,
        repo: p.repo,
        commit: p.commit,
        ...(p.items.some((i) => i.check === "TEST") ? { tests_b64: b64(p.testCode) } : {}),
        ...(browser.length ? { browser_b64: b64(JSON.stringify({ items: browser })) } : {}),
        ...(p.reports ? { reports_page: browser[0]?.page ?? "/" } : {}),
      },
    }),
  });
  if (!res.ok) throw new GithubError(`GitHub could not start the checks (HTTP ${res.status})`);
  const run = res.status === 200 ? ((await res.json()) as { workflow_run_id?: number; html_url?: string }) : {};
  if (!run.workflow_run_id) throw new GithubError("GitHub started the checks but returned no run ID");
  return { runId: String(run.workflow_run_id), runUrl: run.html_url ?? "" };
}

/** Results of a finished run, or "running". `run` is null if it finished without usable results. */
export async function fetchRun(runId: string): Promise<FinishedRun | "running"> {
  const base = `/repos/${process.env.GITHUB_CHECKS_REPO}/actions`;
  const res = await gh(`${base}/runs/${runId}`);
  if (!res.ok) throw new GithubError(`GitHub answered HTTP ${res.status}`);
  if (((await res.json()) as { status: string }).status !== "completed") return "running";

  const list = await gh(`${base}/runs/${runId}/artifacts`);
  if (!list.ok) throw new GithubError(`GitHub answered HTTP ${list.status}`);
  const { artifacts } = (await list.json()) as { artifacts: { id: number; name: string; size_in_bytes: number }[] };
  const download = async (name: string, maxBytes: number) => {
    const found = artifacts.filter((a) => a.name === name);
    if (found.length !== 1 || found[0].size_in_bytes > maxBytes) return null;
    const zip = await gh(`${base}/artifacts/${found[0].id}/zip`);
    if (!zip.ok) throw new GithubError(`GitHub answered HTTP ${zip.status}`);
    return new Uint8Array(await zip.arrayBuffer());
  };
  const [tests, browser, reports] = await Promise.all([
    download("results", 1_000_000),
    download("browser", 20_000_000),
    // Only information, so a problem here must not hold up the real results.
    download("reports", 100_000).catch(() => null),
  ]);
  const seen = browser ? readBrowser(browser) : null;
  return { run: mergeRuns(tests && readResults(tests), seen && { results: seen.results }), shots: seen?.shots ?? [], reports: reports ? readReports(reports) : [] };
}

/** The zip came from a machine that ran untrusted code, so read one small file and nothing else. */
export function readResults(zip: Uint8Array): TestRun | null {
  try {
    const file = unzipSync(zip, { filter: (f) => f.name === "results.json" && f.originalSize <= 1_000_000 })["results.json"];
    return TestRunSchema.parse(JSON.parse(strFromU8(file)));
  } catch {
    return null;
  }
}

export function readReports(zip: Uint8Array): Report[] {
  try {
    const file = unzipSync(zip, { filter: (f) => f.name === "reports.json" && f.originalSize <= 100_000 })["reports.json"];
    return ReportsSchema.parse(JSON.parse(strFromU8(file))).reports;
  } catch {
    return [];
  }
}

const SHOT = new RegExp(`^shots/([A-Za-z0-9_-]{1,50})-(${SIZES.map((s) => s.width).join("|")})\\.jpg$`);
const MAX_SHOT = 1_000_000;
const isJpeg = (b: Uint8Array) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** Results and screenshots. Without readable results the pictures are worth nothing, so both are dropped. */
export function readBrowser(zip: Uint8Array): (BrowserRun & { shots: Shot[] }) | null {
  try {
    const files = unzipSync(zip, { filter: (f) => (f.name === "browser.json" || SHOT.test(f.name)) && f.originalSize <= MAX_SHOT });
    const { results } = BrowserRunSchema.parse(JSON.parse(strFromU8(files["browser.json"])));
    const shots = Object.entries(files).flatMap(([name, bytes]) => {
      const m = SHOT.exec(name);
      return m && isJpeg(bytes) ? [{ itemId: m[1], width: Number(m[2]), image: new Uint8Array(bytes) }] : [];
    });
    return { results, shots };
  } catch {
    return null;
  }
}

/** Reads only the files a question names, at the exact commit. Missing files are left out. */
export async function fetchFiles(repo: string, commit: string, paths: string[]) {
  const files: Record<string, string> = {};
  for (const p of paths.filter(isSafePath)) {
    let res: Response;
    try {
      res = await fetch(`https://raw.githubusercontent.com/${repo}/${commit}/${p.split("/").map(encodeURIComponent).join("/")}`, { cache: "no-store", signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new GithubError(`GitHub did not answer: ${String(e)}`);
    }
    if (res.status === 404) continue;
    if (!res.ok) throw new GithubError(`GitHub answered HTTP ${res.status}`);
    files[p] = (await res.text()).slice(0, MAX_FILE);
  }
  return files;
}
