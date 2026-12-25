/**
 * Test keys only. Called when the server starts and again before every
 * Razorpay call, so a live key can never move real money.
 */
export function assertTestKey(keyId: string | undefined) {
  if (!keyId) return;
  if (keyId.startsWith("rzp_live_")) throw new Error("ProofPay refuses to run with a live Razorpay key. Use an rzp_test_ key.");
  if (!keyId.startsWith("rzp_test_")) throw new Error("RAZORPAY_KEY_ID must start with rzp_test_.");
}
