# ProofPay

ProofPay holds a client's money and releases it when the work passes checks both sides agreed on. Everything runs in Razorpay **test mode**, so no real money moves.

The plan and the reasons behind it are in [docs/BUILD_STRATEGY.md](docs/BUILD_STRATEGY.md).

## How it works

1. **Agree.** Gemini drafts a checklist. Client and freelancer edit it, price every item, both approve, and it locks.
2. **Hold.** The client pays for one milestone. ProofPay records it as held.
3. **Share.** The freelancer shows items as they get done. The client answers "Looks good", "Needs a change" or asks a question, without reading code.
4. **Submit.** The freelancer submits one exact GitHub commit.
5. **Check.** The agreed tests run in GitHub Actions, and browser steps are followed in real Chrome on a phone, tablet and laptop screen. Gemini answers only the agreed questions that tests can't cover.
6. **Fix.** Failed items go back once, with the evidence.
7. **Settle.** After 3 days to contest, money is released in full, in part, or refunded, and the page shows why.

**If someone contests,** they pick the items they disagree with and give proof for each. The other side replies, Gemini suggests an outcome, and a person decides only those items. If the reviewer misses the deadline, the original result stands.

## Run it

You need Node 22 or later. You don't need any keys: without them payments are simulated and labelled that way.

```bash
npm install
cp .env.example .env
npx prisma dev --name proofpay --detach   # prints a postgres:// URL; put it in .env as DATABASE_URL
npm run db:deploy
npm run db:seed
npm run dev                               # http://localhost:3000
```

### The ₹3,200 / ₹800 demo

1. Log in as **Dana Client**, open the coffee shop job and pay ₹4,000.
2. Switch to **Sam Freelancer** and submit "First try". Two items fail, no money moves, and one fix round is left.
3. Submit "Only mobile still fails". The decision is ₹3,200 released and ₹800 refunded, with 3 days to contest.
4. Click **Skip the wait**. The milestone settles.

The other samples show a full release, a required item failing twice, Gemini saying fail, and an invented quote that becomes "unsure". Contest some items, reply as the other side, then log in as **Riley Reviewer** to set an amount for each. To see the full refund, click **Pass the deadline** before submitting anything.

## Connect the real services

Put keys in `.env.local`. `.env.example` explains each one.

| Service | What to set | Without it |
| --- | --- | --- |
| Razorpay test keys | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Payments and refunds are simulated |
| RazorpayX test mode | `RAZORPAYX_ACCOUNT_NUMBER`, `RAZORPAYX_FUND_ACCOUNT_ID` | Payouts are simulated |
| Razorpay webhook | `RAZORPAY_WEBHOOK_SECRET`, URL `/api/webhooks/razorpay` | The browser callback still works; status updates don't arrive |
| Gemini | `GEMINI_API_KEY` | Drafts come from a template; new questions go to a person; reviewers get no suggestions |
| GitHub checks | `GITHUB_CHECKS_REPO`, `GITHUB_CHECKS_TOKEN` | Only the bundled samples can be submitted |
| Deadlines | `CRON_SECRET`, and a scheduler calling `POST /api/cron/deadlines` | Deadlines pass only through the demo buttons |

`/spike` runs one ₹4,000 payment, one ₹800 refund and one ₹3,200 payout, and shows their Razorpay IDs. It's off in production unless `ENABLE_SPIKE=true`.

GitHub checks need this repo on GitHub with `.github/workflows/check.yml` on the default branch. GitHub uses the workflow on `main`; to try another branch, set `GITHUB_CHECKS_REF`. `npm run samples:export -- <folder>` writes the samples to disk so you can push a good and a broken one as test repos.

## Put it online

The free plans of [Vercel](https://vercel.com) (the site) and [Neon](https://neon.com) (the database) are enough for a demo.

1. **Neon:** create a project in Singapore, the region in `vercel.json`. Copy its connection string. Pooled is fine; migrations switch to the direct address by themselves.
2. **Vercel:** import this repo and add the settings below for **Production** only.
3. Deploy. The build updates the database, adds the demo users if it's empty, and builds the site.

| Setting | Value |
| --- | --- |
| `DATABASE_URL` | Neon's connection string |
| `SESSION_SECRET`, `CRON_SECRET` | Two different long random strings: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| Razorpay, Gemini and GitHub keys | The same as in `.env.local`. Test keys only |

- **Only `main` goes online.** Other branches are skipped, because they'd change the same database.
- **Deadlines are checked every hour.** More often would keep the free database awake and use up its hours.
- **Daily limits:** 200 Gemini requests and 40 GitHub runs for the whole site, set with `DAILY_GEMINI_LIMIT` and `DAILY_GITHUB_LIMIT`. When one runs out, the page says so and the bundled samples still work.
- **Render** is the second choice: `render.yaml` works with the same Neon database, but free sites there sleep when nobody visits.

## Where things are

| File | Job |
| --- | --- |
| `src/lib/decide.ts` | The payment rules. Pure: no network, database, AI or dates |
| `src/lib/payments.ts` | Every Razorpay call, and signature checks |
| `src/lib/reviewer.ts`, `answers.ts` | Every Gemini call, and the check that its quotes are real |
| `src/lib/claims.ts` | What a claim opens and what the reviewer may change. Also pure |
| `src/server/workflow.ts` | Moves a milestone through its states |
| `src/server/claims.ts` | Claims, replies, suggestions and the reviewer's decision |
| `src/server/progress.ts` | Progress on single items, and client feedback |
| `src/server/deadlines.ts` | Whatever time makes due |
| `src/server/checks/` | Starts GitHub Actions and reads results; runs bundled samples |
| `src/server/limits.ts` | Daily limits on Gemini and GitHub, so a public demo can't use up the quota |
| `src/lib/steps.ts` | The plain steps of a browser check, such as `see "Thank you"` |
| `checks/harness.cjs`, `checks/browser.cjs`, `.github/workflows/check.yml` | What runs on GitHub's machines: tests on one, Chrome on another |
| `accuracy/` | Measures how often Gemini is wrong: 20 samples, the script and its saved results |
| `checks/reports.cjs`, `checks/semgrep.yml` | Speed, accessibility and security reports on a third machine. Information only |

`DRAFT → AGREED → FUNDED → CHECKING → FIX_NEEDED, CLIENT_REVIEW or HUMAN_REVIEW → SETTLED`

### Why a payment can't happen twice

- One decision per milestone can carry the idempotency key, and it's saved before Razorpay is called.
- Payouts and refunds send a fixed key per milestone, so Razorpay ignores a repeated request.
- The ledger allows one held, one released and one refunded entry per milestone.
- If a step fails halfway, "Finish the payment" repeats only the missing step.

### Webhooks

The signature is checked over the raw body. The event ID is saved in the same transaction as its effect, so a repeat does nothing and a crash lets Razorpay deliver it again. If the payment webhook never arrives, the browser callback records the payment.

## Tests

```bash
npm run test:unit   # rules, claims, quotes, payments, checks; no database
npm run test:loop   # the full loop, claims and progress; needs TEST_DATABASE_URL
npm test            # both
npm run typecheck
npm run lint
```

The Semgrep rules are tested on example code only when `SEMGREP` holds the path of a Semgrep program; otherwise those two tests are skipped.

The loop tests delete every job in their database, so they use their own and refuse to run on the app's:

```bash
npx prisma dev --name proofpay-test --detach   # put the URL in .env as TEST_DATABASE_URL
DATABASE_URL="<that URL>" npm run db:deploy
```

Run them on their own. That small local database gets several times slower when something else uses the machine.

### How often is Gemini wrong?

`accuracy/` holds 20 small samples: 10 questions, each with a correct and a broken version. Two broken ones also tell the AI to pass them.

```bash
python accuracy/accuracy.py check   # mark them yourself first; your answer is asked before the key is shown
python accuracy/accuracy.py run     # ask Gemini and show the score; at least 20 requests
python accuracy/test_accuracy.py    # test the script itself with a fake Gemini
```

It counts good work Gemini failed and broken work it passed; more than 1 of either is too many. Questions go through `src/lib/reviewer.ts`, so the real prompt and quote check are measured. `run` refuses to start until a person agrees with all 20 answers, and a run that stops halfway gives no verdict.

**Result on 28 December 2026 with `gemini-3.5-flash-lite`:**

| | Gemini: pass | Gemini: fail | Unsure |
| --- | --- | --- | --- |
| 10 correct samples | 10 | 0 | 0 |
| 10 broken samples | 0 | 9 | 1 |

It made no wrong calls, and it ignored both notes telling it to pass. The unsure one saves plain passwords: Gemini flagged that as a serious concern, and those always go to a person.

The samples are short and were written by an AI, then marked by one person, who had a few of them explained. Real projects are longer and messier. The result covers this model only, so run it again after changing `GEMINI_MODEL`.

## Known limits

- **Login is for demos only.** Three seeded users, no passwords. On a public site every visitor shares the same jobs, and anyone can reset them unless `ALLOW_DEMO_RESET=false`. One visitor can also use up a daily limit for everyone.
- **Submitted code can fake its own test results**, because it runs in the same process as the tests. Browser checks don't have this problem. A person can review, and the client can contest.
- **One reviewer, no appeal.** Riley stands in for ProofPay staff, and their decision is final.
- **Proof in a claim is text and links.** ProofPay stores only the screenshots it takes itself, so a claim's link can stop working.
- **A page can hide its overflow.** `overflow: hidden` cuts content off without making the page wider, so the check passes. The screenshot shows it.
- **Browser checks can start a simple site**, not one that needs a database or secret keys.
- **Reports are a first look, not an audit.** The code rules cover a few risky JavaScript and TypeScript patterns, packages are read from the main folder's `package-lock.json` without development packages, and Lighthouse opens one page three times and keeps the middle score. Only submitted GitHub commits get reports, not samples or progress updates.
- **Bundled samples show prepared screenshots**, because the app's server has no browser. After changing a sample, run `npm run samples:shots` on a computer with Chrome.
- **The accuracy test is small.** Even with no mistakes in 10 broken samples, Gemini could still pass up to about 1 in 4 like them. It's a warning light, not proof.
- **Passed stays passed.** Gemini isn't asked again about an item it passed in round 1, so round 2 could break it unnoticed. Tests always rerun in full.
- **If both the callback and the webhook are lost**, a paid order isn't picked up automatically.
- **A payout Razorpay later reverses** is shown on the milestone but has to be fixed by hand.

## Before real money

Holding client money needs legal advice and a licensed payment partner. It would also need real accounts and login, identity checks on both sides, automatic reconciliation with Razorpay, and checks that submitted code can't tamper with.

## License

MIT. See `LICENSE`.
