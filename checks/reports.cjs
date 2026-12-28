"use strict";
/**
 * Writes four short reports about a submission. They're information for people
 * and never decide a payment.
 *
 *   node reports.cjs <submission folder> <output file> <page> (--root <folder> | --url <http://...>)
 *
 * speed, accessibility: Lighthouse opens one page in real Chrome.
 * packages: npm audit reads package-lock.json. Nothing is installed.
 * code: Semgrep reads the files with ProofPay's own rules, semgrep.yml.
 *
 * None of these load the submitted code. A report that can't be made says so;
 * it never turns into a bad score.
 */
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { serve } = require("./serve.cjs");

/** Lighthouse scores below this are "worth a look". */
const GOOD_SCORE = 80;
const MAX_DETAILS = 8;
/** GitHub's machines are sometimes slow, which makes a fast page look slow. */
const TRIES = 3;

const report = (kind, status, summary, details = []) => ({
  kind,
  status,
  summary: summary.slice(0, 300),
  details: [...details.slice(0, MAX_DETAILS), ...(details.length > MAX_DETAILS ? [`and ${details.length - MAX_DETAILS} more`] : [])].map((d) => String(d).replace(/\s+/g, " ").slice(0, 300)),
});
const unknown = (kind, why) => report(kind, "UNKNOWN", why);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ---------- Turning each tool's answer into a report ---------- */

/** Of several tries, the one with the middle speed score. A try that failed doesn't count. */
function middleRun(tries) {
  const speed = (lhr) => (lhr.runtimeError ? null : (lhr.categories?.performance?.score ?? null));
  const good = tries.filter((lhr) => speed(lhr) !== null).sort((a, b) => speed(a) - speed(b));
  const middle = good[Math.floor((good.length - 1) / 2)];
  return middle ? { lhr: middle, scores: good.map((lhr) => Math.round(speed(lhr) * 100)) } : { lhr: tries[0], scores: [] };
}

function fromLighthouse(lhr, page, scores = []) {
  const score = (id) => (lhr.runtimeError || typeof lhr.categories?.[id]?.score !== "number" ? null : Math.round(lhr.categories[id].score * 100));
  const make = (kind, id, details) => {
    const s = score(id);
    return s === null ? unknown(kind, "Lighthouse couldn't measure this page") : report(kind, s >= GOOD_SCORE ? "GOOD" : "LOOK", `${s} out of 100 on ${page}, as a phone`, details);
  };
  const shown = (id) => lhr.audits?.[id]?.displayValue;
  const speed = [
    ["Main content appears after", "largest-contentful-paint"],
    ["The page is frozen by scripts for", "total-blocking-time"],
    ["Layout shift while loading (0 is best):", "cumulative-layout-shift"],
  ].flatMap(([label, id]) => (shown(id) ? [`${label} ${shown(id)}`] : []));
  if (scores.length > 1) speed.push(`Speed scores of ${scores.length} tries: ${scores.join(", ")}. The middle one counts.`);
  const problems = (lhr.categories?.accessibility?.auditRefs ?? []).filter((r) => r.weight > 0 && lhr.audits[r.id]?.score === 0).map((r) => lhr.audits[r.id].title);
  return [make("speed", "performance", speed), make("accessibility", "accessibility", problems)];
}

function fromAudit(json) {
  const all = Object.values(json.vulnerabilities ?? {});
  if (!json.metadata?.vulnerabilities) return unknown("packages", "npm audit didn't give an answer");
  const serious = all.filter((v) => v.severity === "critical" || v.severity === "high").sort((a, b) => a.severity.localeCompare(b.severity));
  const minor = all.length - serious.length;
  const also = minor ? ` ${count(minor, "less serious one")}.` : "";
  if (!serious.length) return report("packages", "GOOD", `No high or critical problems.${also}`);
  return report(
    "packages",
    "LOOK",
    `${count(serious.length, "package")} with a high or critical problem.${also}`,
    serious.map((v) => `${v.name} (${v.severity}): ${v.via.find((x) => typeof x === "object")?.title ?? `uses ${v.via.join(", ")}`}`),
  );
}

function fromSemgrep(json) {
  const files = (json.paths?.scanned ?? []).filter((f) => /\.[cm]?[jt]sx?$/i.test(f)).length;
  const partly = new Set((json.errors ?? []).map((e) => e.path).filter(Boolean)).size;
  const but = partly ? `. ${count(partly, "file")} couldn't be read fully` : "";
  const found = json.results.map((r) => `${r.extra.message.trim()} (${r.path.replaceAll("\\", "/")}:${r.start.line})`);
  if (found.length) return report("code", "LOOK", `${count(found.length, "risky pattern")} found${but}`, found);
  if (!files) return unknown("code", "Found no JavaScript or TypeScript files, the only kind these rules cover");
  return report("code", "GOOD", `None of ProofPay's risky patterns in ${count(files, "JavaScript or TypeScript file")}${but}`);
}

/* ---------- Running the tools ---------- */

/** Both tools exit with an error code when they find something, so only the JSON matters. */
const runJson = (cmd, args, cwd) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { cwd, timeout: 90_000, maxBuffer: 50_000_000, shell: process.platform === "win32" && cmd === "npm" }, (error, stdout) => {
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(error ?? new Error(`${cmd} gave no JSON`));
      }
    });
  });

/** The agreed page first, then the usual places. */
async function findPage(base, wanted) {
  for (const p of new Set([wanted, "/", "public/index.html"])) {
    const url = new URL(p.replace(/^\/*/, "/"), base).href;
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (res?.ok && res.headers.get("content-type")?.includes("html")) return { page: p, url };
  }
  return null;
}

async function lighthouseReports(base, wanted) {
  const found = await findPage(base, wanted);
  if (!found) return ["speed", "accessibility"].map((k) => unknown(k, "Found no web page to open"));
  const { default: lighthouse } = await import("lighthouse");
  // A pipe, not a port: the submitted site runs on this machine and could connect to a port.
  const browser = await require("puppeteer-core").launch({ channel: "chrome", pipe: true });
  try {
    const tries = [];
    for (let i = 0; i < TRIES; i++) {
      const tab = await browser.newPage();
      const { lhr } = await lighthouse(found.url, { onlyCategories: ["performance", "accessibility"], maxWaitForLoad: 30_000 }, undefined, tab);
      if (new URL(lhr.finalDisplayedUrl).origin !== new URL(base).origin) return ["speed", "accessibility"].map((k) => unknown(k, "The page sends visitors to another site"));
      tries.push(lhr);
      await tab.close();
    }
    const { lhr, scores } = middleRun(tries);
    return fromLighthouse(lhr, found.page, scores);
  } finally {
    await browser.close();
  }
}

const plainFile = (file) => fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() ?? false;

/** Audits a copy of just two files, so a submitted .npmrc can't point npm at a fake registry. */
async function packageReport(folder, tmp) {
  const [pkg, lock] = ["package.json", "package-lock.json"].map((f) => path.join(folder, f));
  if (!plainFile(pkg)) return unknown("packages", "No package.json in the main folder");
  const { dependencies = {} } = JSON.parse(fs.readFileSync(pkg, "utf8"));
  if (!Object.keys(dependencies).length) return report("packages", "GOOD", "Uses no packages when it runs");
  if (!plainFile(lock)) return unknown("packages", "No package-lock.json, so the exact versions aren't known");
  const dir = path.join(tmp, "packages");
  fs.mkdirSync(dir);
  for (const f of [pkg, lock]) fs.copyFileSync(f, path.join(dir, path.basename(f)));
  return fromAudit(await runJson("npm", ["audit", "--json", "--package-lock-only", "--omit=dev", "--registry=https://registry.npmjs.org/"], dir));
}

/** Scans a copy without links or the freelancer's own Semgrep settings, which could hide files. */
async function codeReport(folder, tmp) {
  const dir = path.join(tmp, "code");
  const skip = new Set([".git", ".semgrepignore", "node_modules"]);
  fs.cpSync(folder, dir, { recursive: true, filter: (f) => !skip.has(path.basename(f)) && !fs.lstatSync(f).isSymbolicLink() });
  // Without this file Semgrep would skip folders such as test/ and dist/ by itself.
  fs.writeFileSync(path.join(dir, ".semgrepignore"), "*.min.js\n");
  const rules = path.join(__dirname, "semgrep.yml");
  return fromSemgrep(await runJson(process.env.SEMGREP || "semgrep", ["scan", "--config", rules, "--json", "--quiet", "--metrics=off", "--disable-version-check", "--disable-nosem", "--no-git-ignore", "--timeout=10", "."], dir));
}

async function main([folder, out, wanted, kind, where]) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "proofpay-reports-"));
  const site = kind === "--root" ? await serve(where) : { url: where, close() {} };
  const safely = (kinds, make) =>
    make().catch((e) => {
      console.error(kinds.join(), e);
      return kinds.map((k) => unknown(k, "This report couldn't be made this time"));
    });
  try {
    // One after another: anything else running would lower the speed score.
    const reports = [
      ...(await safely(["speed", "accessibility"], () => lighthouseReports(site.url, wanted))),
      ...(await safely(["packages"], async () => [await packageReport(folder, tmp)])),
      ...(await safely(["code"], async () => [await codeReport(folder, tmp)])),
    ];
    fs.writeFileSync(out, JSON.stringify({ reports }, null, 1));
  } finally {
    site.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

module.exports = { middleRun, fromLighthouse, fromAudit, fromSemgrep };
if (require.main === module)
  main(process.argv.slice(2)).catch((e) => {
    console.error(e);
    process.exit(1);
  });
