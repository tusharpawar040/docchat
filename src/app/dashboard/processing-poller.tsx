"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function ProcessingPoller({ processing }: { processing: boolean }) {
  const router = useRouter();

  useEffect(() => {
    if (!processing) return;
    const intervalId = window.setInterval(() => router.refresh(), 3000);
    return () => window.clearInterval(intervalId);
  }, [processing, router]);

  return null;
}
