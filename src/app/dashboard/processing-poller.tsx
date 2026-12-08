"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const POLL_INTERVAL_MS = 4_000;
const MAX_POLL_DURATION_MS = 5 * 60 * 1_000;

export function ProcessingPoller({ processingSince }: { processingSince: number[] }) {
  const router = useRouter();
  const processingKey = processingSince.join(",");

  useEffect(() => {
    if (!processingKey) return;

    const latestStartedAt = Math.max(...processingKey.split(",").map(Number));
    const stopAt = latestStartedAt + MAX_POLL_DURATION_MS;
    const remaining = stopAt - Date.now();
    if (remaining <= 0) return;

    const intervalId = window.setInterval(() => router.refresh(), POLL_INTERVAL_MS);
    const stopTimeout = window.setTimeout(() => {
      window.clearInterval(intervalId);
      router.refresh();
    }, remaining);
    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(stopTimeout);
    };
  // processingKey stabilizes the list dependency across server refreshes.
  }, [processingKey, router]);

  return null;
}
