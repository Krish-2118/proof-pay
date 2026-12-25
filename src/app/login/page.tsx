import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { db } from "@/server/db";
import { loginAs } from "@/app/actions";

export const metadata: Metadata = { title: "Log in" };

const BLURB: Record<string, string> = {
  CLIENT: "Posts the job, approves the checklist, pays each milestone, contests a decision.",
  FREELANCER: "Approves the checklist, submits a commit, fixes what failed, contests a decision.",
  REVIEWER: "Decides contested payments and unclear results, with a written reason.",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="page" style={{ maxWidth: 960 }}>
      <Link href="/" className="logo">
        <span className="logo-mark" />
        <span>ProofPay</span>
      </Link>
      <h1 className="page-title" style={{ marginTop: 40 }}>
        Pick a demo login.
      </h1>
      <p className="lead-sm">No sign-up. Open two browsers (or a private window) to act as the client and the freelancer side by side.</p>
      <Suspense fallback={<div className="login-grid" aria-busy="true" />}>
        <UserCards searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function UserCards({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const { reset } = await searchParams;
  const users = await db.user.findMany({ orderBy: { role: "asc" } });
  return (
    <>
      {reset && (
        <p role="status" className="notice">
          Demo data was reset.
        </p>
      )}
      {users.length === 0 ? (
        <p className="error">No users yet. Run <code>npm run db:seed</code>.</p>
      ) : (
        <div className="login-grid">
          {users.map((u) => (
            <form key={u.id} action={loginAs.bind(null, u.id)}>
              <button type="submit" className="login-card">
                <span className={`role-chip ${u.role}`} style={{ justifySelf: "start" }}>
                  {u.role.toLowerCase()}
                </span>
                <span style={{ fontSize: 22, fontWeight: 600, letterSpacing: "-.02em" }}>{u.name}</span>
                <span className="mono-xs mute">{u.email}</span>
                <span className="mute" style={{ fontSize: 15 }}>
                  {BLURB[u.role]}
                </span>
              </button>
            </form>
          ))}
        </div>
      )}
    </>
  );
}
