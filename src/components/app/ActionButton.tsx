"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/app/actions";

/** A button that calls a bound server action and shows its error inline. */
export function ActionButton({
  action,
  children,
  className = "btn",
  pendingLabel,
  disabled,
}: {
  action: () => Promise<ActionResult>;
  children: React.ReactNode;
  className?: string;
  pendingLabel?: string;
  disabled?: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  return (
    <span style={{ display: "inline-grid", gap: 6 }}>
      <button
        type="button"
        className={className}
        disabled={pending || disabled}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await action();
            if (!r.ok) setError(r.error ?? "Something went wrong");
            else router.refresh();
          })
        }
      >
        {pending ? (pendingLabel ?? "Working…") : children}
      </button>
      {error && (
        <span role="alert" className="error">
          {error}
        </span>
      )}
    </span>
  );
}

export function FormMessage({ state }: { state: ActionResult }) {
  if (state.error)
    return (
      <p role="alert" className="error" style={{ margin: 0 }}>
        {state.error}
      </p>
    );
  if (state.message)
    return (
      <p role="status" className="notice" style={{ margin: 0 }}>
        {state.message}
      </p>
    );
  return null;
}
