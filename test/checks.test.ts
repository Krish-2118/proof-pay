import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { parseRepoUrl, readBrowser, readResults } from "@/server/checks/github";
import { preparedBrowser, runSample } from "@/server/checks/sample-runner";
import { mergeRuns } from "@/server/checks/types";
import { COFFEE_TESTS, ORDERING, SAMPLES, isCoffeeTests } from "@/server/demo/coffee-shop";

const MOBILE = ORDERING.items.find((i) => i.check === "BROWSER")!;

const failures = async (key: string) => (await runSample(key, COFFEE_TESTS)).results.filter((r) => !r.passed);

describe("bundled samples, run through the real harness", () => {
  it.concurrent("a good and a broken sample give the right results", async () => {
    expect(await failures("complete")).toEqual([]);
    const f = await failures("broken");
    expect(f.map((r) => r.name)).toEqual(["test_empty_cart_rejected"]);
    expect(f[0].error).toMatch(/empty cart returned 201, expected 400/);
    expect(f[0].location).toMatch(/^milestone\.test\.cjs:\d+$/);
  });
  it.concurrent("only the browser check fails in the ₹3,200 sample", async () => {
    expect(await failures("mobile-broken")).toEqual([]);
    const { run, shots } = await preparedBrowser("mobile-broken", [{ id: "m", ...MOBILE }]);
    expect(run.results).toMatchObject([{ id: "m", passed: false, error: expect.stringMatching(/Phone \(375 px\): the page is \d+ px wide/) }]);
    expect(shots.map((s) => s.width)).toEqual([375, 768, 1440]);
  });
  it("every sample has prepared browser results for its exact code, and other steps have none", async () => {
    for (const s of SAMPLES) expect((await preparedBrowser(s.key, [{ id: "m", ...MOBILE }])).run.results, `${s.key} changed: run npm run samples:shots`).toMatchObject([{ passed: !/wide|mobile/i.test(s.label) }]);
    expect((await preparedBrowser("complete", [{ id: "m", ...MOBILE, question: "fits the screen" }])).run.results).toEqual([]);
  });
  it("jobs signed with the older tests can still use the samples", () => {
    expect(isCoffeeTests(COFFEE_TESTS)).toBe(true);
    expect(isCoffeeTests(COFFEE_TESTS + " ")).toBe(false);
  });
  it.concurrent("a project that doesn't load is reported, not lost", async () => {
    expect((await runSample("complete", `require("../missing.js");`)).loadError).toMatch(/Cannot find module/);
  });
  it.concurrent("the sample process can't read outside its folder or see secrets", async () => {
    process.env.SECRET_PROBE = "leak";
    const run = await runSample("complete", `test("files", () => require("node:fs").readFileSync(${JSON.stringify(process.cwd() + "/package.json")}));\ntest("env", () => assert.equal(process.env.SECRET_PROBE, undefined));`);
    expect(run.results.map((r) => r.passed)).toEqual([false, true]);
    expect(run.results[0].error).toMatch(/restricted|ERR_ACCESS_DENIED|permission/i);
  });
});

describe("results from GitHub", () => {
  const ok = { loadError: null, results: [{ name: "t", passed: true, ms: 1 }] };
  const zip = (name: string, body: string) => zipSync({ [name]: strToU8(body) });
  it("reads results.json", () => expect(readResults(zip("results.json", JSON.stringify(ok)))).toEqual(ok));
  it("gives null for anything else, which later counts as unsure", () => {
    expect(readResults(zip("other.json", "{}"))).toBeNull();
    expect(readResults(zip("results.json", "not json"))).toBeNull();
    expect(readResults(zip("results.json", JSON.stringify({ results: "all passed" })))).toBeNull();
    expect(readResults(zip("results.json", " ".repeat(1_000_001)))).toBeNull();
    expect(readResults(new Uint8Array([1, 2, 3]))).toBeNull();
  });
});

describe("browser results from GitHub", () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);
  const results = strToU8(JSON.stringify({ results: [{ id: "abc", passed: true, ms: 1 }] }));
  it("keeps the expected pictures and nothing else", () => {
    const seen = readBrowser(zipSync({ "browser.json": results, "shots/abc-375.jpg": JPEG, "shots/abc-400.jpg": JPEG, "shots/../x-375.jpg": JPEG, "shots/abc-768.jpg": strToU8("<svg onload=alert(1)>"), "evil.html": strToU8("x") }));
    expect(seen?.shots.map((s) => [s.itemId, s.width])).toEqual([["abc", 375]]);
    expect(readBrowser(zipSync({ "shots/abc-375.jpg": JPEG }))).toBeNull();
    expect(readBrowser(new Uint8Array([1, 2]))).toBeNull();
  });
  it("submitted code can't pass a browser check from the test machine", () => {
    const forged = { loadError: null, results: [{ name: "t", passed: true, ms: 1 }, { name: "browser:abc", passed: true, ms: 1 }] };
    expect(mergeRuns(forged, null)?.results.map((r) => r.name)).toEqual(["t"]);
    expect(mergeRuns(forged, { results: [{ id: "abc", passed: false, ms: 1, error: "no" }] })?.results).toMatchObject([{ name: "t" }, { name: "browser:abc", passed: false }]);
    expect(mergeRuns(null, null)).toBeNull();
  });
});

it("accepts only plain public GitHub repo links", () => {
  expect(parseRepoUrl("https://github.com/sam/coffee.git")).toBe("sam/coffee");
  expect(parseRepoUrl(" https://github.com/sam/coffee-shop/ ")).toBe("sam/coffee-shop");
  for (const bad of ["http://github.com/a/b", "https://github.com/a", "https://github.com/a/..", "https://evil.com/a/b", "https://github.com/a/b/tree/main", "https://github.com@evil.com/a/b", "https://github.com/a/b?x=1"]) expect(parseRepoUrl(bad)).toBeNull();
});
