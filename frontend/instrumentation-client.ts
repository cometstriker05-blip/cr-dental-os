// Error reporting loads only when NEXT_PUBLIC_SENTRY_DSN is set in Vercel, and
// after the page has started, so it never adds to what a screen waits on.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  Promise.all([import("@sentry/nextjs"), import("@/lib/sentry")]).then(([Sentry, { sentryOptions }]) => {
    Sentry.init(sentryOptions(dsn));
  });
}
