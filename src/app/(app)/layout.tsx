import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { requireUser } from "@/server/auth";
import { paymentsMode, payoutsMode } from "@/lib/payments";
import { reviewerEnabled, reviewerModel } from "@/lib/reviewer";
import { githubEnabled } from "@/server/checks/github";
import { logout } from "@/app/actions";
import Loading from "./loading";

/**
 * The static shell prerenders; everything that depends on the
 * signed-in user streams inside Suspense. Each page also calls requireUser().
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <header className="app-header">
        <div className="inner">
          <Link href="/" className="logo">
            <span className="logo-mark" />
            <span>ProofPay</span>
          </Link>
          <Suspense fallback={<div className="app-nav" />}>
            <UserNav />
          </Suspense>
        </div>
      </header>
      <div className="mode-banner">
        <div className="inner">
          <Suspense fallback={<span>&nbsp;</span>}>
            <Modes />
          </Suspense>
        </div>
      </div>
      <main className="page">
        <Suspense fallback={<Loading />}>{children}</Suspense>
      </main>
    </>
  );
}

/** Read per request, so it's right even if keys were added after the build. */
async function Modes() {
  await connection();
  const mode = paymentsMode();
  return (
    <>
      <span>Razorpay: {mode === "test" ? `test mode, payouts ${payoutsMode() === "test" ? "real test API" : "simulated"}` : "simulated (no test keys set)"}</span>
      <span>Reviewer: {reviewerEnabled() ? reviewerModel() : "saved demo answers only (no GEMINI_API_KEY)"}</span>
      <span>Checks: {githubEnabled() ? "GitHub Actions" : "bundled samples only"}</span>
    </>
  );
}

async function UserNav() {
  const user = await requireUser();
  return (
    <>
      <nav className="app-nav" aria-label="App">
        {user.role !== "REVIEWER" && <Link href="/dashboard">Jobs</Link>}
        {user.role === "CLIENT" && <Link href="/jobs/new">Post a job</Link>}
        <Link href="/review">Review queue</Link>
      </nav>
      <div className="who">
        <span className={`role-chip ${user.role}`}>{user.role.toLowerCase()}</span>
        <span>{user.name}</span>
        <form action={logout}>
          <button type="submit" className="btn btn-outline btn-sm">
            Switch user
          </button>
        </form>
      </div>
    </>
  );
}
