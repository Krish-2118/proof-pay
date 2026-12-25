"use strict";
/**
 * Runs the agreed tests against a project and reports one result per test.
 *
 *   node harness.cjs <test file> [results.json]
 *
 * Used by .github/workflows/check.yml for freelancer submissions, and by the
 * app for the bundled demo samples only. Test files get two globals:
 * test(name, fn) and assert (node:assert/strict).
 */
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const testFile = path.resolve(process.argv[2]);
const outFile = process.argv[3] ? path.resolve(process.argv[3]) : null;
const writeFile = fs.writeFileSync;
const tests = [];
globalThis.test = (name, fn) => tests.push({ name, fn });
globalThis.assert = assert;

/** Where in the agreed test file the check failed. */
function locate(err) {
  const base = path.basename(testFile);
  for (const line of String((err && err.stack) || "").split("\n")) {
    const m = line.slice(Math.max(0, line.indexOf(base + ":"))).match(/^([^:]+):(\d+)/);
    if (line.includes(base + ":") && m) return `${m[1]}:${m[2]}`;
  }
  return "";
}

function withTimeout(promise, ms) {
  let t;
  const late = new Promise((_, reject) => {
    t = setTimeout(() => reject(new Error(`Test timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(t));
}

(async () => {
  const out = { loadError: null, results: [] };
  try {
    require(testFile);
  } catch (e) {
    out.loadError = String((e && e.stack) || e).split("\n").slice(0, 6).join("\n").slice(0, 2000);
  }
  for (const t of tests) {
    const started = Date.now();
    try {
      await withTimeout(Promise.resolve().then(t.fn), 3000);
      out.results.push({ name: t.name, passed: true, ms: Date.now() - started });
    } catch (e) {
      const message = String((e && e.message) || e).split("\n")[0].slice(0, 300);
      out.results.push({ name: t.name, passed: false, ms: Date.now() - started, error: `${(e && e.name) || "Error"}: ${message}`, location: locate(e) });
    }
  }
  const json = JSON.stringify(out);
  if (outFile) writeFile(outFile, json);
  else process.stdout.write(`\n__PROOFPAY_RESULTS__${json}\n`);
  process.exit(0);
})();
