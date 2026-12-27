// Loaded before ask.ts in the tests. Replaces fetch, so no test can reach Gemini.
let calls = 0;
globalThis.fetch = async (url, init) => {
  if (!String(url).startsWith("https://generativelanguage.googleapis.com/")) throw new Error(`Unexpected address: ${url}`);
  const text = JSON.parse(init.body).contents[0].parts[0].text;
  calls++;
  if (process.env.FAKE === "busy-once" && calls === 1) return new Response("", { status: 429 });
  if (process.env.FAKE === "always-busy") return new Response("", { status: 429 });
  if (/"?expected"?|answer key/i.test(text)) throw new Error("The answer key was sent");
  // Quote line 1 of the first file, or make something up.
  const [, file, first] = text.match(/=== (.+) ===\n1: (.*)/);
  const quote = process.env.FAKE === "invented" ? "this.isNotInTheFile()" : first;
  const answer = { status: "pass", file, line: 1, quote, explanation: "Fake", suggestion: "", serious_concern: "" };
  return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] });
};
