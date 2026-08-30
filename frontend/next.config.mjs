/** @type {import('next').NextConfig} */
const nextConfig = {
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
