"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

const query = "(prefers-reduced-motion: reduce)";

/** True when the visitor asked for reduced motion. */
export function useReducedMotion() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** A counter that advances every `ms` while the tab is visible and motion is allowed. */
export function useTicker(ms = 650) {
  const reduced = useReducedMotion();
  const [t, setT] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const id = setInterval(() => {
      if (!document.hidden) setT((x) => x + 1);
    }, ms);
    return () => clearInterval(id);
  }, [ms, reduced]);
  return { t, still: reduced };
}

export function Pulse({ still }: { still?: boolean }) {
  return <span className="pulse" style={still ? { animation: "none" } : undefined} aria-hidden="true" />;
}

/**
 * Scroll reveal: elements with data-reveal fade up (or, with
 * data-reveal="line", draw left to right) the first time they enter the
 * viewport. Elements already on screen at load are left alone.
 */
export function RevealObserver() {
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced || !("IntersectionObserver" in window)) return;
    const ease = "cubic-bezier(.16,1,.3,1)";
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          const el = e.target as HTMLElement;
          io.unobserve(el);
          el.style.opacity = "";
          const line = el.dataset.reveal === "line";
          el.animate(
            line
              ? [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }]
              : [{ opacity: 0, transform: "translateY(28px)" }, { opacity: 1, transform: "none" }],
            { duration: line ? 1200 : 800, delay: Number(el.dataset.delay || 0), easing: ease, fill: "backwards" },
          );
        }),
      { threshold: 0.12 },
    );
    document.querySelectorAll<HTMLElement>("[data-reveal]").forEach((el) => {
      if (el.getBoundingClientRect().top > window.innerHeight * 0.92) {
        el.style.opacity = "0";
        io.observe(el);
      }
    });
    return () => io.disconnect();
  }, [reduced]);
  return null;
}
