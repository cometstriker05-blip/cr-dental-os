import { ImageResponse } from "next/og";

// Home-screen icon for iPhone/iPad ("Add to Home Screen"): the Dental OS mark, full bleed.
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", background: "#134E4A", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <svg width="120" height="120" viewBox="0 0 32 32" fill="none">
          <path d="M16 3.5a12.5 12.5 0 0 1 8.8 3.6M28.5 16a12.5 12.5 0 0 1-3.7 8.9M16 28.5a12.5 12.5 0 0 1-8.9-3.7M3.5 16A12.5 12.5 0 0 1 7.2 7.1" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M16 9.5c-1.6 0-2.2.7-3.3.7-1 0-1.7-.7-2.4-.2-.9.7-.7 2.3-.4 4 .3 1.5.5 3.4 1 5 .3 1.2.7 2 1.3 2 .7 0 .8-1 1-2s.3-1.7 1-1.7.8.7 1 1.7.3 2 1 2c.6 0 1-.8 1.3-2 .5-1.6.7-3.5 1-5 .3-1.7.5-3.3-.4-4-.7-.5-1.4.2-2.4.2-1.1 0-1.7-.7-3.3-.7z" fill="white" />
        </svg>
      </div>
    ),
    size,
  );
}
