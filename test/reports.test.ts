/** Turning each tool's answer into a report, and the rules on real example code. */
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { readReports } from "@/server/checks/github";
import { ReportsSchema, type Report } from "@/server/checks/types";

const { middleRun, fromLighthouse, fromAudit, fromSemgrep } = createRequire(import.meta.url)("../checks/reports.cjs") as {
  middleRun(tries: unknown[]): { lhr: unknown; scores: number[] };
  fromLighthouse(lhr: unknown, page: string, scores?: number[]): Report[];
  fromAudit(json: unknown): Report;
  fromSemgrep(json: unknown): Report;
};

describe("reports", () => {
  const lhr = (speed: number | null, access: number | null) => ({
    categories: { performance: { score: speed }, accessibility: { score: access, auditRefs: [{ id: "alt", weight: 10 }, { id: "ok", weight: 1 }, { id: "hint", weight: 0 }] } },
    audits: { alt: { score: 0, title: "Images have no text" }, ok: { score: 1, title: "Fine" }, hint: { score: 0, title: "Not scored" }, "largest-contentful-paint": { displayValue: "1.2 s" } },
  });

  it("80 is good, 79 is worth a look, and no score is neither", () => {
    expect(fromLighthouse(lhr(0.8, 0.79), "/").map((r) => r.status)).toEqual(["GOOD", "LOOK"]);
    expect(fromLighthouse(lhr(0.8, 0.79), "/")[1].details).toEqual(["Images have no text"]);
    expect(fromLighthouse(lhr(null, null), "/").map((r) => r.status)).toEqual(["UNKNOWN", "UNKNOWN"]);
    expect(fromLighthouse({ ...lhr(1, 1), runtimeError: { code: "NO_FCP" } }, "/")[0].status).toBe("UNKNOWN");
  });

  it("one slow try doesn't decide the speed score, and a failed try doesn't count", () => {
    const [slow, mid, fast] = [lhr(0.73, 1), lhr(0.98, 1), lhr(1, 1)];
    expect(middleRun([slow, fast, mid])).toEqual({ lhr: mid, scores: [73, 98, 100] });
    expect(middleRun([lhr(null, 1), fast, slow])).toEqual({ lhr: slow, scores: [73, 100] }); // of two, the lower one
    expect(middleRun([{ ...fast, runtimeError: { code: "X" } }, lhr(null, 1)]).scores).toEqual([]);
    expect(fromLighthouse(mid, "/", [73, 98, 100])[0]).toMatchObject({ status: "GOOD", details: expect.arrayContaining(["Speed scores of 3 tries: 73, 98, 100. The middle one counts."]) });
  });

  it("only high and critical package problems need a look", () => {
    const meta = { metadata: { vulnerabilities: {} } };
    const low = { name: "a", severity: "low", via: [{ title: "Small" }] };
    expect(fromAudit({ ...meta, vulnerabilities: {} }).status).toBe("GOOD");
    expect(fromAudit({ ...meta, vulnerabilities: { low } })).toMatchObject({ status: "GOOD", summary: "No high or critical problems. 1 less serious one." });
    const r = fromAudit({ ...meta, vulnerabilities: { low, b: { name: "b", severity: "high", via: ["c"] }, c: { name: "c", severity: "critical", via: [{ title: "Runs code" }] } } });
    expect(r).toMatchObject({ status: "LOOK", details: ["c (critical): Runs code", "b (high): uses c"] });
    expect(fromAudit({ error: { code: "ENOTFOUND" } }).status).toBe("UNKNOWN");
  });

  it("no code to read isn't a clean result, and long lists are cut", () => {
    expect(fromSemgrep({ results: [], paths: { scanned: [".semgrepignore", "app.py"] } }).status).toBe("UNKNOWN");
    expect(fromSemgrep({ results: [], errors: [{ path: "b.ts" }, { path: "b.ts" }], paths: { scanned: ["a.js", "b.ts"] } })).toMatchObject({ status: "GOOD", summary: expect.stringMatching(/2 JavaScript.*1 file couldn't/) });
    const many = fromSemgrep({ paths: { scanned: ["a"] }, results: Array(20).fill({ path: "a", start: { line: 1 }, extra: { message: "x".repeat(900) } }) });
    expect(many.details.at(-1)).toBe("and 12 more");
    expect(ReportsSchema.safeParse({ reports: [many] }).success).toBe(true);
  });

  it("reads one small file from GitHub's zip, and anything odd counts as no reports", () => {
    const good = { reports: [{ kind: "speed", status: "GOOD", summary: "90", details: [] }] };
    const zip = (x: unknown) => zipSync({ "reports.json": strToU8(JSON.stringify(x)), "other.txt": strToU8("x") });
    expect(readReports(zip(good))).toEqual(good.reports);
    expect(readReports(zip({ reports: [{ ...good.reports[0], kind: "release" }] }))).toEqual([]);
    expect(readReports(new Uint8Array([1]))).toEqual([]);
  });
});

/** Set SEMGREP to a Semgrep program to run this. It isn't a project dependency. */
describe.skipIf(!process.env.SEMGREP)("semgrep.yml", () => {
  const scan = (name: string, files: Record<string, string> = {}) => {
    const dir = mkdtempSync(path.join(tmpdir(), "proofpay-rules-"));
    try {
      cpSync(path.join("test/fixtures/reports", name), dir, { recursive: true });
      for (const [f, text] of Object.entries({ ...files, "package.json": "{}" })) writeFileSync(path.join(dir, f), text);
      const out = path.join(dir, "out.json");
      execFileSync(process.execPath, ["checks/reports.cjs", dir, out, "/", "--root", dir], { stdio: "pipe" });
      const { reports } = ReportsSchema.parse(JSON.parse(readFileSync(out, "utf8")));
      return reports.find((r) => r.kind === "code")!;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  it("finds every bad line, even when the project tries to hide it", () => {
    const bad = ["bad.js", "Post.jsx", "test/hidden.js"].reduce((n, f) => n + readFileSync(`test/fixtures/reports/risky/${f}`, "utf8").split("\n").filter((l) => /\/\/ .*BAD/.test(l) && !l.startsWith("//")).length, 0);
    const r = scan("risky", { "notes.txt": `key=AKIA${"ABCDEFGHIJKLMNOP"}` });
    expect(r).toMatchObject({ status: "LOOK", summary: expect.stringMatching(new RegExp(`^${bad + 1} risky patterns`)) });
    expect(JSON.stringify(r)).not.toContain("ABCDEFGH");
  }, 60_000);
  it("leaves similar but safe code alone", () => {
    expect(scan("safe")).toMatchObject({ status: "GOOD", details: [] });
  }, 60_000);
});
