import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center text-center py-24 px-4">
      <p className="tabular-nums text-6xl font-medium text-clinical mb-4">404</p>
      <h1 className="text-2xl font-serif font-semibold text-ink mb-2">We couldn't find that page</h1>
      <p className="text-sm text-muted max-w-sm mb-8">
        The link may be old, or the record may have been removed. Try search (Ctrl + K) or head back to the dashboard.
      </p>
      <Link
        href="/"
        className="bg-primary text-onPrimary text-sm font-medium px-4 h-9 inline-flex items-center rounded-md hover:bg-primaryDark transition-colors"
      >
        Go to dashboard
      </Link>
    </div>
  );
}
