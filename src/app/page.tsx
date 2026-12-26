import Link from "next/link";
import { HeroPanel } from "@/components/landing/HeroPanel";
import { HowItWorks } from "@/components/landing/HowItWorks";
import { SettlementDemo } from "@/components/landing/SettlementDemo";
import { ScopeDemo } from "@/components/landing/ScopeDemo";
import { RevealObserver } from "@/components/landing/motion";

const GITHUB_URL = process.env.NEXT_PUBLIC_GITHUB_URL || "https://github.com/Krish-2118/proof-pay";
const VIDEO_ID = process.env.NEXT_PUBLIC_DEMO_VIDEO_ID;

const MODULES: [string, string][] = [
  ["Contract", "Drafts the checklist, clears approvals on every edit, and locks it when both sides approve"],
  ["Payments", "Razorpay Checkout, refunds and RazorpayX payouts, each sent with a key that stops it happening twice"],
  ["Checks", "GitHub Actions runs the agreed tests on the submitted commit, with no secrets and a 10-minute limit"],
  ["Reviewer", "Gemini answers fixed questions, and every quote is checked against the real file"],
];
const MODULES_AFTER: [string, string][] = [
  ["Ledger", "Records held, released and refunded amounts. Held always equals released plus refunded"],
  ["Review queue", "Contested or unclear cases wait for a person, who sets the amounts with a written reason"],
  ["Decision page", "Checklist, evidence, decision and Razorpay IDs for every milestone"],
];

export default function Landing() {
  return (
    <div style={{ overflowX: "hidden" }}>
      <RevealObserver />
      <header className="site-header">
        <Link href="#top" className="logo">
          <span className="logo-mark" />
          <span>ProofPay</span>
        </Link>
        <nav className="site-nav" aria-label="Sections">
          <a href="#how">How it works</a>
          <a href="#settle">Payment rules</a>
          <a href="#trail">Decision page</a>
          <a href="#scope">Change requests</a>
          <a href="#build">Architecture</a>
        </nav>
        <Link href="/login" className="btn" style={{ flex: "none" }}>
          Try the demo
        </Link>
      </header>

      <main>
        <section id="top" className="wrap hero">
          <div className="hero-copy">
            <div className="hero-tags">
              <span>Razorpay test mode</span>
              <span className="dot" />
              <span>Open source</span>
            </div>
            <h1 className="h1">
              Payment follows <span className="hl">proof.</span>
            </h1>
            <p className="lead">
              ProofPay holds a client&apos;s money and releases it when the work passes checks both sides agreed on. Each checklist item has a price, so a milestone can be paid in
              full, in part, or refunded.
            </p>
            <div className="hero-ctas">
              <Link href="/login" className="btn btn-lg">
                Try the demo
              </Link>
              <a href={GITHUB_URL} className="link-btn">
                View on GitHub
              </a>
            </div>
            <p className="mono-xs mute" style={{ margin: "22px 0 0", fontSize: 13 }}>
              Log in as the client, the freelancer or the reviewer. No sign-up.
            </p>
          </div>
          <div className="hero-panel-wrap">
            <HeroPanel />
          </div>
        </section>

        <section className="wrap" style={{ paddingBottom: "clamp(64px,9vw,128px)" }}>
          <div className="eyebrow" style={{ paddingBottom: 18 }}>
            What goes wrong in freelance payments, and the rule that stops it
          </div>
          <div data-reveal className="problem-row" style={{ borderTopColor: "var(--ink)" }}>
            <div className="k">Underpaid</div>
            <div className="v">Money is only taken off for an agreed item that failed, with the evidence on the page.</div>
          </div>
          <div data-reveal data-delay="90" className="problem-row">
            <div className="k">Ignored</div>
            <div className="v">If the client goes silent, passed items are paid after 3 days. If the freelancer never delivers, the client gets everything back.</div>
          </div>
          <div data-reveal data-delay="180" className="problem-row" style={{ borderBottom: "1px solid var(--line)" }}>
            <div className="k">Unpaid extras</div>
            <div className="v">A request outside the locked checklist gets its own price, checklist and payment.</div>
          </div>
        </section>

        <section id="how" className="wrap section">
          <div data-reveal className="section-head">
            <div aria-hidden="true" className="bignum">
              01
            </div>
            <div className="copy">
              <div className="eyebrow">How it works</div>
              <h2 className="h2" style={{ maxWidth: "20ch" }}>
                The checklist is agreed before money moves.
              </h2>
            </div>
          </div>
          <HowItWorks />
        </section>

        <section id="settle" className="wrap section">
          <div data-reveal className="section-head">
            <div className="copy">
              <div className="eyebrow">Payment rules · try them</div>
              <h2 className="h2" style={{ maxWidth: "19ch" }}>
                AI alone never takes money away.
              </h2>
              <p className="lead-sm" style={{ maxWidth: "50ch" }}>
                Change a result and watch the decision change. This milestone holds ₹4,000, and this is the same function the app uses.
              </p>
            </div>
            <div aria-hidden="true" className="bignum">
              02
            </div>
          </div>
          <SettlementDemo />
          <div data-reveal className="rules">
            <div>
              <div className="mono-sm mute">Settled once</div>
              <p style={{ margin: "12px 0 0", maxWidth: "46ch" }}>
                The decision and its idempotency key are saved before Razorpay is called, so a double click or a retry can&apos;t pay twice.
              </p>
            </div>
            <div>
              <div className="mono-sm mute">No evidence, no deduction</div>
              <p style={{ margin: "12px 0 0", maxWidth: "46ch" }}>
                A fail without evidence counts as unsure, and anything unsure goes to a person.
              </p>
            </div>
          </div>
        </section>

        <section id="trail" className="wrap section">
          <div data-reveal className="section-head">
            <div aria-hidden="true" className="bignum">
              03
            </div>
            <div className="copy">
              <div className="eyebrow">Decision page</div>
              <h2 className="h2" style={{ maxWidth: "18ch" }}>
                Every rupee has a reason.
              </h2>
              <p className="lead-sm" style={{ maxWidth: "50ch" }}>
                Each milestone has a page that reads in one direction: checklist, evidence, decision, payment.
              </p>
            </div>
          </div>
          <div data-reveal className="panel">
            <div className="mono-sm pmute row-between" style={{ paddingBottom: "clamp(24px,3vw,40px)" }}>
              <span>Coffee shop website · Ordering</span>
              <span className="pink">Settled · ₹3,200 of ₹4,000</span>
            </div>
            <div className="trail-grid">
              <TrailCol color="var(--accent)" line={0} delay={150} k="Checklist" v="Works on mobile" s="Optional, worth ₹800. Approved by both." />
              <div className="trail-col">
                <div className="trail-node">
                  <span className="sq12" style={{ background: "var(--bad)" }} />
                  <span className="ln" data-reveal="line" data-delay="350" />
                </div>
                <div data-reveal data-delay="500">
                  <div className="trail-k">Evidence</div>
                  <div className="mono-xs" style={{ marginTop: 10, fontSize: 13, lineHeight: 1.6, overflowWrap: "anywhere" }}>
                    <span style={{ color: "var(--bad)" }}>test_fits_mobile failed</span>
                    <br />
                    fixed width of 960px is wider than a 375px phone
                    <br />
                    <span className="pmute">milestone.test.cjs:24</span>
                  </div>
                </div>
              </div>
              <TrailCol color="var(--accent)" line={700} delay={850} k="Decision" v="₹3,200 released, ₹800 refunded" s="Only an optional test failed in round 2." />
              <TrailCol color="var(--accent)" delay={1100} k="Payment" v="One payout, one refund" s="Shown with their Razorpay IDs." last />
            </div>
          </div>
        </section>

        <section id="scope" className="wrap section">
          <div className="scope-wrap">
            <div data-reveal style={{ flex: "1 1 340px", minWidth: 0 }}>
              <div aria-hidden="true" className="bignum">
                04
              </div>
              <div className="eyebrow" style={{ marginTop: 28 }}>
                Change requests
              </div>
              <h2 className="h2" style={{ maxWidth: "16ch" }}>
                Extra work gets its own price.
              </h2>
              <p className="lead-sm" style={{ maxWidth: "46ch" }}>
                When the client asks for something new, ProofPay compares it with the locked checklist. If it&apos;s covered, nothing changes. If not, it becomes a small milestone
                of its own.
              </p>
            </div>
            <ScopeDemo />
          </div>
        </section>

        <section className="wrap section">
          <div data-reveal className="review-band">
            <div style={{ flex: "1.4 1 360px", minWidth: 0 }}>
              <div className="eyebrow">When the rules aren&apos;t enough</div>
              <h2 className="h2" style={{ maxWidth: "20ch" }}>
                A person has the final word.
              </h2>
            </div>
            <div style={{ flex: "1 1 300px", minWidth: 0 }}>
              <p style={{ margin: 0, color: "var(--mute)", maxWidth: "44ch" }}>
                Either side can contest single items within 3 days, with proof. Required items that fail twice and answers Gemini isn&apos;t sure about also wait for a reviewer, and the money stays held until
                then.
              </p>
              <div className="mono-xs" style={{ marginTop: 20, display: "grid", gridTemplateColumns: "minmax(0,1fr) auto", gap: "6px 16px", alignItems: "center", padding: "14px 0", borderTop: "1px solid var(--line)", fontSize: 13 }}>
                <span>Bakery website · contested by the client</span>
                <span className="chip-accent">₹4,000 held</span>
              </div>
            </div>
          </div>
        </section>

        <section id="build" className="wrap section">
          <div data-reveal className="section-head">
            <div className="copy">
              <div className="eyebrow">Architecture</div>
              <h2 className="h2" style={{ maxWidth: "20ch" }}>
                The payment decision is one small function.
              </h2>
              <p className="lead-sm">It never calls Gemini, Razorpay or the database, which makes it easy to test and to explain.</p>
            </div>
            <div aria-hidden="true" className="bignum">
              05
            </div>
          </div>
          <div data-reveal style={{ borderBottom: "1px solid var(--line)" }}>
            {MODULES.map(([k, v]) => (
              <div key={k} className="mod-row">
                <div className="k">{k}</div>
                <div className="v">{v}</div>
              </div>
            ))}
            <div className="mod-row" style={{ borderTop: "1px solid var(--ink)", borderBottom: "1px solid var(--ink)" }}>
              <div className="k">
                <span style={{ background: "var(--accent)", padding: "1px 7px", borderRadius: 5 }}>Decision</span>
              </div>
              <div className="v" style={{ color: "var(--ink)" }}>
                Checklist and results in; release, refund, fix round or human review out
              </div>
            </div>
            {MODULES_AFTER.map(([k, v], i) => (
              <div key={k} className="mod-row" style={i === 0 ? { borderTop: 0 } : undefined}>
                <div className="k">{k}</div>
                <div className="v">{v}</div>
              </div>
            ))}
          </div>
          <div data-reveal className="pills">
            {["Next.js and TypeScript", "PostgreSQL and Prisma", "Razorpay, test mode", "GitHub Actions", "Gemini"].map((p) => (
              <span key={p}>{p}</span>
            ))}
          </div>
        </section>

        <section id="run" className="run">
          <div className="wrap" style={{ paddingTop: "clamp(64px,9vw,128px)", paddingBottom: 40 }}>
            <div data-reveal className="row-between" style={{ alignItems: "flex-end", gap: "32px clamp(32px,5vw,80px)" }}>
              <div style={{ flex: "1 1 380px", minWidth: 0 }}>
                <h2 className="h1" style={{ margin: 0, fontSize: "clamp(40px,5.6vw,80px)" }}>
                  Run it <span className="hl" style={{ color: "var(--panel)" }}>yourself.</span>
                </h2>
                <p className="pmute" style={{ margin: "22px 0 0", maxWidth: "48ch" }}>
                  Take the coffee shop job from a signed checklist to a ₹3,200 payout and an ₹800 refund.
                </p>
              </div>
              <div className="actions" style={{ gap: "14px 24px" }}>
                <Link href="/login" className="btn btn-accent" style={{ height: 56, padding: "0 30px", fontSize: 17 }}>
                  Try the demo
                </Link>
                <a href={GITHUB_URL} className="link-btn">
                  View on GitHub
                </a>
              </div>
            </div>
            <div data-reveal className="video">
              {VIDEO_ID ? (
                <iframe src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}`} title="ProofPay demo video" allow="encrypted-media; picture-in-picture" allowFullScreen />
              ) : (
                <span className="mono-xs pmute" style={{ background: "var(--panel)", padding: "8px 14px", borderRadius: 8, textAlign: "center", fontSize: 13 }}>
                  demo video · under 3 minutes · set NEXT_PUBLIC_DEMO_VIDEO_ID to embed it here
                </span>
              )}
            </div>
            <footer className="footer-line">
              <span>ProofPay · open source · MIT</span>
              <span>Razorpay test mode only. No real money moves.</span>
            </footer>
          </div>
        </section>
      </main>
    </div>
  );
}

function TrailCol({ color, line, delay, k, v, s, last }: { color: string; line?: number; delay: number; k: string; v: string; s: string; last?: boolean }) {
  return (
    <div className="trail-col" style={last ? { paddingRight: 0 } : undefined}>
      <div className="trail-node">
        <span className="sq12" style={{ background: color }} />
        {!last && <span className="ln" data-reveal="line" data-delay={line || undefined} />}
      </div>
      <div data-reveal data-delay={delay}>
        <div className="trail-k">{k}</div>
        <div className="trail-v">{v}</div>
        <div className="trail-s">{s}</div>
      </div>
    </div>
  );
}
