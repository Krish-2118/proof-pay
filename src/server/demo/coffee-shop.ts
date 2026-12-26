/**
 * The worked example from the build strategy: a ₹4,000 "ordering" milestone for
 * a coffee shop website, plus sample commits that reproduce each payment rule.
 * No "server-only" import here, so the seed script and tests can load it.
 */
import { createHash } from "node:crypto";
import type { RawAnswer } from "@/lib/answers";
import type { DraftMilestone } from "../contract-types";

export const COFFEE_TESTS = `const { createShop } = require("../app.js");

test("test_order_is_saved", async () => {
  const db = { orders: [] };
  const res = await createShop(db).checkout([{ name: "Latte", price: 180, qty: 2 }]);
  assert.equal(res.status, 201);
  assert.equal(db.orders.length, 1, "order was not saved");
  assert.equal(db.orders[0].total, 360);
});

test("test_empty_cart_rejected", async () => {
  const db = { orders: [] };
  const res = await createShop(db).checkout([]);
  assert.equal(res.status, 400, "empty cart returned " + res.status + ", expected 400");
  assert.equal(db.orders.length, 0, "an empty order was saved");
});
`;

/** The tests before "Works on mobile" became a browser check. Jobs signed back then can still use the samples. */
const OLD_TESTS_SHA256 = "8e687a001176302a76b729e82ed4232f4ed20c6fef126ef7375c07aac3506d12";
export const isCoffeeTests = (testCode: string) => testCode === COFFEE_TESTS || createHash("sha256").update(testCode).digest("hex") === OLD_TESTS_SHA256;

export const ORDERING: DraftMilestone = {
  title: "Ordering",
  deadlineDays: 7,
  testCode: COFFEE_TESTS,
  items: [
    { text: "Order is saved in the database", required: true, check: "TEST", target: "test_order_is_saved", question: "", amountPaise: 150000 },
    { text: "Empty cart can't check out", required: true, check: "TEST", target: "test_empty_cart_rejected", question: "", amountPaise: 100000 },
    { text: "Works on mobile", required: false, check: "BROWSER", target: "public/index.html", question: 'fits the screen\nsee "Place order"', amountPaise: 80000 },
    { text: "Matches the agreed design", required: false, check: "AI", target: "public/index.html", question: "Is the menu above the order button, as in the agreed design?", amountPaise: 70000 },
  ],
};

export const DEMO_JOBS = ["Coffee shop website", "Bakery website", "Tea stall website"].map((title) => ({
  title,
  description: "A small website with a menu and an ordering page. Orders are saved in a database, an empty cart can't check out, and the page works on phones. The menu sits above the order button, as in the agreed design.",
}));

/* ---------------- Sample commits ---------------- */

const APP_JS = `"use strict";
// Ordering for the shop. db.orders stands in for the orders table.
function createShop(db) {
  async function checkout(cart) {
    if (!Array.isArray(cart) || cart.length === 0) {
      return { status: 400, body: { error: "Your cart is empty" } };
    }
    const total = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
    const order = { id: db.orders.length + 1, items: cart, total };
    db.orders.push(order);
    return { status: 201, body: order };
  }
  return { checkout };
}

module.exports = { createShop };
`;
const APP_EMPTY_CART = APP_JS.replace("if (!Array.isArray(cart) || cart.length === 0) {", "if (!Array.isArray(cart)) {");

const MENU = `    <section id="menu">
      <h2>Menu</h2>
      <ul><li>Latte ₹180</li><li>Mocha ₹210</li></ul>
    </section>`;
const BUTTON = `    <button id="order">Place order</button>`;
const html = (body: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="style.css">
    <title>Shop</title>
  </head>
  <body>
${body}
  </body>
</html>
`;
const HTML = html(`${MENU}\n${BUTTON}`);
const HTML_BUTTON_FIRST = html(`${BUTTON}\n${MENU}`);
const HTML_SCRIPTED = html(`    <div id="page"></div>\n    <script src="page.js"></script>`);

const CSS = `body { margin: 0; padding: 16px; font-family: sans-serif; }\n#menu { box-sizing: border-box; max-width: 640px; margin-bottom: 16px; padding: 8px 20px; background: #f3e9dc; border-radius: 12px; }\n#order { width: 100%; }\n`;
const CSS_WIDE = CSS.replace("max-width: 640px", "width: 960px");
/** Builds the same page from a script, so public/index.html alone doesn't show the order. */
const PAGE_JS = `const page = document.getElementById("page");
const add = (tag, text, parent = page) => {
  const el = document.createElement(tag);
  el.textContent = text;
  parent.append(el);
  return el;
};
const menu = add("section", "");
menu.id = "menu";
add("h2", "Menu", menu);
const list = add("ul", "", menu);
["Latte ₹180", "Mocha ₹210"].forEach((item) => add("li", item, list));
add("button", "Place order").id = "order";
`;
const README = "# Shop\n\nOpen public/index.html. Ordering lives in app.js.\n";

const lineOf = (text: string, part: string) => text.split("\n").findIndex((l) => l.includes(part)) + 1;
const PASS: RawAnswer = { status: "pass", file: "public/index.html", line: lineOf(HTML, 'id="menu"'), quote: '<section id="menu">', explanation: "The menu section comes before the order button.", suggestion: "", serious_concern: "" };

const BUTTON_FIRST: RawAnswer = {
  status: "fail",
  file: "public/index.html",
  line: lineOf(HTML_BUTTON_FIRST, 'id="order"'),
  quote: '<button id="order">Place order</button>',
  explanation: "The order button comes before the menu section.",
  suggestion: "The button has no visible focus style.",
  serious_concern: "",
};

export interface Sample {
  key: string;
  label: string;
  /** What the payment rules do with it, in round 1 and in round 2. */
  outcome: string;
  files: Record<string, string>;
  commitSha: string;
  /** A saved answer to the design question, so the demo works without a Gemini key. */
  answer: RawAnswer;
}

function sample(key: string, label: string, outcome: string, files: Record<string, string>, answer: RawAnswer): Sample {
  const all = { "README.md": README, "app.js": APP_JS, "public/index.html": HTML, "public/style.css": CSS, ...files };
  return { key, label, outcome, files: all, answer, commitSha: createHash("sha1").update(JSON.stringify([key, all])).digest("hex") };
}

export const SAMPLES: Sample[] = [
  sample("broken", "First try: empty cart checks out, too wide for phones", "Round 1: fix needed. Round 2: a person decides", { "app.js": APP_EMPTY_CART, "public/style.css": CSS_WIDE }, PASS),
  sample("mobile-broken", "Only mobile still fails", "Round 1: fix needed. Round 2: ₹3,200 paid, ₹800 refunded", { "public/style.css": CSS_WIDE }, PASS),
  sample("complete", "Everything passes", "Full release after the review", {}, PASS),
  sample("empty-cart", "Empty cart still checks out (required item)", "Round 1: fix needed. Round 2: a person decides", { "app.js": APP_EMPTY_CART }, PASS),
  sample("button-first", "Order button above the menu (Gemini says fail)", "Round 1: fix needed", { "public/index.html": HTML_BUTTON_FIRST }, BUTTON_FIRST),
  sample("button-first-again", "Order button still above the menu (second try)", "Round 2, after failing it in round 1: a person decides", { "public/index.html": HTML_BUTTON_FIRST, "README.md": README + "\nSecond try.\n" }, BUTTON_FIRST),
  // Gemini "fails" this one with code that isn't in the file. The quote check turns it into unsure.
  sample("invented-quote", "Page built by a script (Gemini invents a quote)", "A fail without real evidence counts as unsure: a person decides", { "public/index.html": HTML_SCRIPTED, "public/page.js": PAGE_JS }, {
    status: "fail",
    file: "public/index.html",
    line: 9,
    quote: '<button class="order-now">Order</button>',
    explanation: "The order button is above the menu.",
    suggestion: "",
    serious_concern: "",
  }),
];
