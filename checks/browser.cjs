"use strict";
/**
 * Opens a site in real Chrome at three sizes, follows the agreed steps, and
 * takes one screenshot per size.
 *
 *   node browser.cjs <plan.json> <output folder> (--root <folder> | --url <http://...>)
 *
 * plan.json: { items: [{ id, page, steps }] }, already checked by ProofPay.
 * Output: browser.json and shots/<id>-<width>.jpg.
 *
 * This process never loads the submitted code. It only talks to the site the
 * way a visitor would, so the site can't edit the results or the pictures.
 */
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright-core");

const SIZES = [
  { name: "Phone", width: 375, height: 812, touch: true },
  { name: "Tablet", width: 768, height: 1024, touch: true },
  { name: "Laptop", width: 1440, height: 900, touch: false },
];
const STEP_MS = 5000;
const MAX_SHOT = 2000;
/** Runs in the page, only for the picture. The result is already known by then. */
const drawEdge = ([left, height]) => {
  const line = document.createElement("div");
  line.style.cssText = `all:initial;position:absolute;top:0;left:${left}px;width:4px;height:${height}px;background:#e5251b;z-index:2147483647`;
  document.documentElement.append(line);
};
const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".ico": "image/x-icon", ".woff2": "font/woff2" };

/** Serves files from one folder, and nothing outside it, not even through a link. */
function serve(root) {
  const base = fs.realpathSync(root);
  const server = http.createServer((req, res) => {
    const end = (code, body, type = "text/plain") => res.writeHead(code, { "Content-Type": `${type}; charset=utf-8` }).end(body);
    try {
      let file = path.join(base, decodeURIComponent(new URL(req.url, "http://x").pathname));
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
      if (!fs.existsSync(file)) return end(404, "Not found");
      file = fs.realpathSync(file);
      if (!file.startsWith(base + path.sep)) return end(403, "Outside the project");
      end(200, fs.readFileSync(file), TYPES[path.extname(file).toLowerCase()] || "application/octet-stream");
    } catch {
      end(400, "Bad request");
    }
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}

class StepFailed extends Error {}
const failed = (message) => {
  throw new StepFailed(message);
};

async function open(page, base, where) {
  const res = await page.goto(new URL(where.replace(/^\/*/, "/"), base).href, { waitUntil: "load", timeout: 15_000 }).catch(() => null);
  if (!res) failed(`${where} didn't open`);
  if (res.status() >= 400) failed(`${where} answered with error ${res.status()}`);
}

async function firstVisible(locators, ms) {
  const until = Date.now() + ms;
  do {
    for (const l of locators) {
      const n = Math.min(await l.count(), 20);
      for (let i = 0; i < n; i++) if (await l.nth(i).isVisible()) return l.nth(i);
    }
    await new Promise((r) => setTimeout(r, 100));
  } while (Date.now() < until);
  return null;
}

async function run(step, page, cdp, base, size) {
  if (step.do === "open") return open(page, base, step.page);
  if (step.do === "fits") {
    await page.waitForLoadState("networkidle", { timeout: STEP_MS }).catch(() => {});
    // Asked from Chrome itself. The page's own scripts could lie about its width.
    const { cssContentSize } = await cdp.send("Page.getLayoutMetrics");
    const width = Math.round(cssContentSize.width);
    if (width > size.width + 1) failed(`the page is ${width} px wide, so it doesn't fit`);
    return;
  }
  if (step.do === "gone") {
    const until = Date.now() + STEP_MS;
    while (await firstVisible([page.getByText(step.text)], 0)) {
      if (Date.now() > until) failed(`“${step.text}” is still on the page`);
      await new Promise((r) => setTimeout(r, 100));
    }
    return;
  }
  const named = (role) => page.getByRole(role, { name: step.text });
  if (step.do === "see") {
    if (!(await firstVisible([page.getByText(step.text), named("button"), named("link"), named("img"), named("textbox")], STEP_MS))) failed(`“${step.text}” isn't on the page`);
    return;
  }
  if (step.do === "click") {
    const target = (await firstVisible([named("button"), named("link"), named("checkbox"), named("radio"), page.getByText(step.text)], STEP_MS)) || failed(`there's no “${step.text}” to click`);
    await target.click({ timeout: STEP_MS }).catch(() => failed(`“${step.text}” can't be clicked`));
    return;
  }
  if (step.do === "type") {
    const field = (await firstVisible([page.getByLabel(step.into), page.getByPlaceholder(step.into)], STEP_MS)) || failed(`there's no “${step.into}” field`);
    await field.fill(step.text, { timeout: STEP_MS }).catch(() => failed(`can't type into “${step.into}”`));
    return;
  }
  throw new Error(`Unknown step ${step.do}`);
}

async function check(browser, base, item, size, shots) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, isMobile: size.touch, hasTouch: size.touch, serviceWorkers: "block", acceptDownloads: false });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    let error = "";
    try {
      await open(page, base, item.page);
      for (const step of item.steps) await run(step, page, cdp, base, size);
    } catch (e) {
      if (!(e instanceof StepFailed)) throw e;
      error = `${size.name} (${size.width} px): ${e.message}`;
    }
    // The first screen at this size. If the page is wider, show the rest too, with a red line where the screen ends.
    const wide = Math.min(Math.round((await cdp.send("Page.getLayoutMetrics")).cssContentSize.width), MAX_SHOT);
    const width = wide > size.width + 1 ? wide : size.width;
    if (width > size.width) await page.evaluate(drawEdge, [size.width, size.height]).catch(() => {});
    const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 70, clip: { x: 0, y: 0, width, height: size.height, scale: 1 }, captureBeyondViewport: true });
    fs.writeFileSync(path.join(shots, `${item.id}-${size.width}.jpg`), Buffer.from(data, "base64"));
    return error;
  } finally {
    await context.close();
  }
}

(async () => {
  const [planFile, out, kind, where] = process.argv.slice(2);
  const { items } = JSON.parse(fs.readFileSync(planFile, "utf8"));
  const shots = path.join(out, "shots");
  fs.mkdirSync(shots, { recursive: true });
  const site = kind === "--root" ? await serve(where) : { url: where, close() {} };
  const browser = await chromium.launch({ channel: "chrome", chromiumSandbox: true });
  const results = [];
  try {
    for (const item of items) {
      const started = Date.now();
      const errors = [];
      for (const size of SIZES) errors.push(await check(browser, site.url, item, size, shots));
      const error = errors.filter(Boolean).join("\n").slice(0, 1000);
      results.push({ id: item.id, passed: !error, ms: Date.now() - started, ...(error ? { error } : {}) });
    }
  } finally {
    await browser.close();
    site.close();
  }
  fs.writeFileSync(path.join(out, "browser.json"), JSON.stringify({ results }));
})().catch((e) => {
  console.error(e);
  process.exit(1); // No results file: ProofPay treats that as unsure, never as a fail.
});
