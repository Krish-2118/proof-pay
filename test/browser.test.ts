/** The real runner in the Chrome on this computer. Skipped where Chrome isn't installed. */
import { execFile } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { parseSteps } from "@/lib/steps";
import pkg from "../package.json";

const chrome = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/opt/google/chrome/chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].some(existsSync);
const page = (body: string, head = '<meta name="viewport" content="width=device-width">') => `<!doctype html><head>${head}</head><body style="margin:0">${body}</body>`;

const FILES = {
  "index.html": page(`<label>Name <input id="n"></label><button onclick="document.body.append('Thank you, ' + document.getElementById('n').value)">Pay</button><p style="display:none">Hidden offer</p>`),
  // Chrome zooms out on a page that is too wide and may round its width up by 1 px, so the errors below allow that.
  // Claims to be narrow, and hides the scrollbar. Chrome itself still knows better.
  "liar.html": page(`<div style="width:900px">Wide</div><script>for (const p of ["scrollWidth", "clientWidth", "offsetWidth"]) Object.defineProperty(HTMLElement.prototype, p, { get: () => 375 }); window.innerWidth = 375;</script>`),
  "old.html": page(`<p>No viewport tag</p>`, ""),
};
const CHECKS: [id: string, target: string, steps: string, error: RegExp | null][] = [
  ["order", "/", 'type "Asha" into "Name"\nclick "Pay"\nsee "Thank you, Asha"\nfits the screen', null],
  ["hidden", "/", `don't see "Hidden offer"`, null],
  ["liar", "liar.html", "fits the screen", /^Phone \(375 px\): the page is 90[01] px wide.*\nTablet \(768 px\): the page is 900 px wide[^\n]*$/],
  ["old", "old.html", "fits the screen", /^Phone \(375 px\): the page is 98[01] px wide/],
  ["gone", "missing.html", "fits the screen", /missing\.html answered with error 404/],
];

describe.skipIf(!chrome)("browser runner", () => {
  it("follows the steps at three sizes, isn't fooled by the page, and takes a picture of each", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "proofpay-browser-"));
    try {
      await mkdir(path.join(dir, "site"));
      for (const [name, body] of Object.entries(FILES)) await writeFile(path.join(dir, "site", name), body);
      await writeFile(path.join(dir, "plan.json"), JSON.stringify({ items: CHECKS.map(([id, target, steps]) => ({ id, page: target, steps: parseSteps(steps).steps })) }));
      await promisify(execFile)(process.execPath, ["checks/browser.cjs", path.join(dir, "plan.json"), path.join(dir, "out"), "--root", path.join(dir, "site")]);
      const { results } = JSON.parse(await readFile(path.join(dir, "out", "browser.json"), "utf8")) as { results: { id: string; passed: boolean; error?: string }[] };
      for (const [id, , , error] of CHECKS) {
        const r = results.find((x) => x.id === id)!;
        if (error) expect(r.error, id).toMatch(error);
        expect(r.passed, `${id}: ${r.error}`).toBe(!error);
        for (const width of [375, 768, 1440]) expect(existsSync(path.join(dir, "out", "shots", `${id}-${width}.jpg`))).toBe(true);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

it("GitHub uses the same browser driver version as this project", () => {
  expect(readFileSync(".github/workflows/check.yml", "utf8")).toContain(`playwright-core@${pkg.devDependencies["playwright-core"]}`);
});
