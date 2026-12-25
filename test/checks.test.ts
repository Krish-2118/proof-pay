import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { parseRepoUrl, readResults } from "@/server/checks/github";
import { runSample } from "@/server/checks/sample-runner";
import { COFFEE_TESTS } from "@/server/demo/coffee-shop";

const failures = async (key: string) => (await runSample(key, COFFEE_TESTS)).results.filter((r) => !r.passed);

describe("bundled samples, run through the real harness", () => {
  it.concurrent("a good and a broken sample give the right results", async () => {
    expect(await failures("complete")).toEqual([]);
    const f = await failures("broken");
    expect(f.map((r) => r.name)).toEqual(["test_empty_cart_rejected", "test_fits_mobile"]);
    expect(f[0].error).toMatch(/empty cart returned 201, expected 400/);
    expect(f[1].error).toMatch(/960px is wider than a 375px phone/);
    expect(f[1].location).toMatch(/^milestone\.test\.cjs:\d+$/);
  });
  it.concurrent("only mobile fails in the ₹3,200 sample", async () => {
    expect((await failures("mobile-broken")).map((r) => r.name)).toEqual(["test_fits_mobile"]);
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

it("accepts only plain public GitHub repo links", () => {
  expect(parseRepoUrl("https://github.com/sam/coffee.git")).toBe("sam/coffee");
  expect(parseRepoUrl(" https://github.com/sam/coffee-shop/ ")).toBe("sam/coffee-shop");
  for (const bad of ["http://github.com/a/b", "https://github.com/a", "https://github.com/a/..", "https://evil.com/a/b", "https://github.com/a/b/tree/main", "https://github.com@evil.com/a/b", "https://github.com/a/b?x=1"]) expect(parseRepoUrl(bad)).toBeNull();
});
