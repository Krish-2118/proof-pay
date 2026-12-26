import { describe, expect, it } from "vitest";
import { isPage, parseSteps } from "./steps";

describe("parseSteps", () => {
  it("reads every kind of step, however it's typed", () => {
    expect(parseSteps(`Open "/cart"\n\n type “Asha” into "Name"\nclick "Pay now".\nsee "Thank you"\nDon’t see "Error"\nfits the screen`)).toEqual({
      error: "",
      steps: [{ do: "open", page: "/cart" }, { do: "type", text: "Asha", into: "Name" }, { do: "click", text: "Pay now" }, { do: "see", text: "Thank you" }, { do: "gone", text: "Error" }, { do: "fits" }],
    });
  });
  it.each([
    ["", /at least one step/],
    ["looks nice", /isn't a step/],
    ['see ""', /isn't a step/],
    ['see " "', /isn't a step/],
    ['open "https://evil.example"', /isn't a page/],
    ['open "/../secret"\nfits the screen', /isn't a page/],
    ['click "Pay"', /say what should be there/],
    [Array(16).fill("fits the screen").join("\n"), /at most 15/],
  ])("refuses %j", (text, error) => expect(parseSteps(text).error).toMatch(error));
});

it("a page is a path on the site, never another site", () => {
  for (const ok of ["/", "public/index.html", "/a/b-c"]) expect(isPage(ok)).toBe(true);
  for (const bad of ["", "//evil.example", "https://evil.example", "../x", "/a?b", "/a b"]) expect(isPage(bad)).toBe(false);
});
