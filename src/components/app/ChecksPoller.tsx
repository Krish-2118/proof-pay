"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { refreshChecks } from "@/app/actions";

/** While checks run, ask the server to look for results every 10 seconds. */
export function ChecksPoller({ milestoneId }: { milestoneId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      try {
        const r = await refreshChecks(milestoneId);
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
  }, [milestoneId, router]);

  return error ? (
    <p role="alert" className="error" style={{ margin: 0 }}>
      {error}
    </p>
  ) : null;
}
