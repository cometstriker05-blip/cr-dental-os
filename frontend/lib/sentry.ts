import type { BrowserOptions, ErrorEvent, Breadcrumb } from "@sentry/nextjs";

// Error reports leave the clinic, so they carry the stack trace and the page,
// never patient details: no replays, no request bodies, no user identity, no
// console output, and query strings (which hold search terms like a patient's
// name or phone) are cut off every URL.

const stripQuery = (url?: string) => (url ? url.split("?")[0] : url);

function scrubEvent(event: ErrorEvent): ErrorEvent | null {
  delete event.user;
  if (event.request) {
    event.request.url = stripQuery(event.request.url);
    delete event.request.query_string;
    delete event.request.data;
    delete event.request.cookies;
    delete event.request.headers;
  }
  return event;
}

function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  if (crumb.category === "console") return null;
  if (crumb.data) {
    for (const key of ["url", "to", "from"]) {
      if (typeof crumb.data[key] === "string") crumb.data[key] = stripQuery(crumb.data[key]);
    }
  }
  return crumb;
}

export function sentryOptions(dsn: string | undefined): BrowserOptions {
  return {
    dsn,
    enabled: Boolean(dsn),
    environment: process.env.NEXT_PUBLIC_VERCEL_ENV || process.env.NODE_ENV,
    // Everything here defaults to "collect" in this SDK version; switch it all off.
    // beforeSend/beforeBreadcrumb below scrub again in case a default changes.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
    },
    // Errors only; page speed is already covered by Vercel Speed Insights.
    tracesSampleRate: 0,
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}
