// Content-Security-Policy: everything comes from this site, except the
// in-browser handwriting reader (tesseract.js), which fetches its engine and
// English language data from jsDelivr / projectnaptha and runs it in a blob
// worker with WebAssembly. Inline scripts stay allowed for Next.js's own
// bootstrap and the theme script in app/layout.tsx.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://cdn.jsdelivr.net",
  "worker-src 'self' blob: https://cdn.jsdelivr.net",
  "connect-src 'self' https://cdn.jsdelivr.net https://tessdata.projectnaptha.com https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), payment=(), usb=()" },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  async headers() {
    // Dev needs eval for fast refresh, so the strict policy applies to production builds only.
    if (process.env.NODE_ENV !== "production") return [];
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async rewrites() {
    // In production, NEXT_PUBLIC_API_URL points at the backend's Vercel
    // deployment (a different domain from the frontend). This rewrite proxies
    // /api/* through the Next.js server so the browser only ever talks to one
    // origin — avoids CORS entirely and keeps lib/api.ts's relative paths working
    // unchanged in both local dev and production.
    const backend = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";
    return [
      {
        source: "/api/:path*",
        destination: `${backend}/api/:path*`,
      },
    ];
  },
};
export default nextConfig;
