import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Dental OS", template: "%s · Dental OS" },
  description: "Appointments, case notes, prescriptions and bills for a dental clinic.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Dental OS", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#f6f6f4", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <body className="min-h-dvh text-[14px] leading-[1.45]">{children}</body>
    </html>
  );
}
