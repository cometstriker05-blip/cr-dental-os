"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Keeps a shared list fresh while the tablet sits on it. */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
