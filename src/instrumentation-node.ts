import { assertTestKey } from "@/lib/razorpay-keys";

/**
 * Next.js logs an error thrown at startup but keeps the process alive,
 * so a live key stops the process instead.
 */
export function refuseLiveKey() {
  try {
    assertTestKey(process.env.RAZORPAY_KEY_ID);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
