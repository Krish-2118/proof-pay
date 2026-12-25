import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/server/auth";
import { paymentsMode, payoutsMode } from "@/lib/payments";
import { SpikeSteps } from "./SpikeSteps";
import { spikeEnabled } from "./enabled";

export const metadata: Metadata = { title: "Razorpay test" };

const NEEDED = ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAYX_ACCOUNT_NUMBER", "RAZORPAYX_FUND_ACCOUNT_ID"];

export default async function Spike() {
  await requireUser();
  if (!spikeEnabled()) notFound();
  const missing = NEEDED.filter((k) => !process.env[k]);
  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <div>
        <h1 className="page-title">Razorpay test</h1>
        <p className="lead-sm">Runs one payment, refund and payout outside any milestone. Compare the IDs with your Razorpay test dashboards.</p>
      </div>
      {missing.length > 0 && (
        <p className="muted-box notice">
          Not set yet: {missing.join(", ")}. Those steps are simulated until you add them to <code>.env.local</code>.
        </p>
      )}
      {payoutsMode() === "test" && <p className="muted-box notice">Real test payouts stay &ldquo;processing&rdquo; until you move them to &ldquo;processed&rdquo; in the RazorpayX dashboard.</p>}
      <SpikeSteps keyId={paymentsMode() === "test" ? process.env.RAZORPAY_KEY_ID! : null} />
    </div>
  );
}
