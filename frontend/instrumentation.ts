import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/sentry";

// Server-side rendering errors (the browser side is in instrumentation-client.ts).
export function register() {
  Sentry.init(sentryOptions(process.env.NEXT_PUBLIC_SENTRY_DSN));
}

export const onRequestError = Sentry.captureRequestError;
