@AGENTS.md

# ProofPay rules
- Read docs/BUILD_STRATEGY.md before planning any feature.
- Razorpay TEST keys only. Refuse to start if a key begins with rzp_live_.
- All Razorpay calls live in lib/payments.ts. All Gemini calls live in lib/reviewer.ts.
- lib/decide.ts is pure: no network, database, AI or dates inside it.
- Store money in paise as integers. Convert to rupees only for display.
- A milestone settles once. Save the Decision and its idempotency key before calling Razorpay.
- Verify the signature on every payment callback and webhook. Ignore repeated webhook events.
- Never run submitted code inside the app. Checks run only in GitHub Actions, with no secrets.
- Update tests in the same change. Run them before saying a task is done.
- After each task, explain the change in plain words, as if I must defend it in an interview.
- Never commit secrets.
