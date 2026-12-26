"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { refreshChecks, refreshUpdates } from "@/app/actions";

/** While checks of a submission, or of progress updates, run: ask the server to look for results every 10 seconds. */
export function ChecksPoller({ milestoneId, updates = false }: { milestoneId: string; updates?: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      try {
        const r = await (updates ? refreshUpdates : refreshChecks)(milestoneId);
        if (stopped) return;
        setError(r.ok ? null : (r.error ?? "Could not check"));
        router.refresh();
        if (r.data?.state === "done") return;
      } catch {
        if (stopped) return;
        setError("Couldn't reach the server. Trying again.");
      }
      timer = setTimeout(look, 10_000);
    };
    timer = setTimeout(look, 3_000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [milestoneId, router, updates]);

  return error ? (
    <p role="alert" className="error" style={{ margin: 0 }}>
      {error}
    </p>
  ) : null;
}
