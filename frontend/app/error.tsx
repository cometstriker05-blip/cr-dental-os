"use client";

import { useEffect } from "react";
import Link from "next/link";

/** Catches rendering errors inside a page so one broken screen doesn't blank the whole app. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex flex-col items-center justify-center text-center py-24 px-4">
      <div className="w-14 h-14 rounded-full bg-danger/10 text-danger flex items-center justify-center text-2xl mb-5" aria-hidden>
        !
      </div>
      <h1 className="text-2xl font-serif font-semibold text-ink mb-2">This screen hit a problem</h1>
      <p className="text-sm text-muted max-w-sm mb-8">
        Nothing you saved has been lost. Try again — if it keeps happening, note what you clicked and let your admin know.
      </p>
      <div className="flex gap-3">
        <button
          onClick={reset}
          className="bg-primary text-onPrimary text-sm font-medium px-4 h-9 inline-flex items-center rounded-md hover:bg-primaryDark transition-colors"
        >
          Try again
        </button>
        <Link href="/" className="border border-line text-ink text-sm font-semibold px-5 py-2.5 rounded-lg hover:bg-surface transition-colors">
          Go to dashboard
        </Link>
      </div>
      {error.digest && <p className="text-[11px] text-muted mt-6">Reference: {error.digest}</p>}
    </div>
  );
}
