import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center text-center py-24 px-4">
      <p className="text-6xl font-serif font-semibold text-primary mb-4">404</p>
      <h1 className="text-2xl font-serif font-semibold text-ink mb-2">We couldn't find that page</h1>
      <p className="text-sm text-muted max-w-sm mb-8">
        The link may be old, or the record may have been removed. Try search (Ctrl + K) or head back to the dashboard.
      </p>
      <Link
        href="/"
        className="bg-primary text-white text-sm font-semibold px-5 py-2.5 rounded-lg shadow-card hover:bg-primaryDark transition-colors"
      >
        Go to dashboard
      </Link>
    </div>
  );
}
