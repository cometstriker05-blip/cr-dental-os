import { ImageResponse } from "next/og";

// PNG app icons for Android (installed app and the APK built from this site).
// "maskable" keeps the mark inside the centre safe zone, so launchers can crop
// it to a circle or squircle without clipping it.
const MARK = (size: number) => (
  <svg width={size} height={size} viewBox="0 0 32 32" fill="none">
    <path d="M16 3.5a12.5 12.5 0 0 1 8.8 3.6M28.5 16a12.5 12.5 0 0 1-3.7 8.9M16 28.5a12.5 12.5 0 0 1-8.9-3.7M3.5 16A12.5 12.5 0 0 1 7.2 7.1" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M16 9.5c-1.6 0-2.2.7-3.3.7-1 0-1.7-.7-2.4-.2-.9.7-.7 2.3-.4 4 .3 1.5.5 3.4 1 5 .3 1.2.7 2 1.3 2 .7 0 .8-1 1-2s.3-1.7 1-1.7.8.7 1 1.7.3 2 1 2c.6 0 1-.8 1.3-2 .5-1.6.7-3.5 1-5 .3-1.7.5-3.3-.4-4-.7-.5-1.4.2-2.4.2-1.1 0-1.7-.7-3.3-.7z" fill="white" />
  </svg>
);

const VARIANTS: Record<string, { size: number; mark: number; radius: number }> = {
  "192.png": { size: 192, mark: 124, radius: 42 },
  "512.png": { size: 512, mark: 330, radius: 112 },
  "maskable-512.png": { size: 512, mark: 250, radius: 0 },
};

export function generateStaticParams() {
  return Object.keys(VARIANTS).map((variant) => ({ variant }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ variant: string }> }) {
  const v = VARIANTS[(await params).variant];
  if (!v) return new Response("Not found", { status: 404 });
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", background: "#C62E27", borderRadius: v.radius, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {MARK(v.mark)}
      </div>
    ),
    { width: v.size, height: v.size },
  );
}
