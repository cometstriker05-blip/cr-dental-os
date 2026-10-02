import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { SpeedInsights } from "@vercel/speed-insights/next";
import NavShell from "@/components/NavShell";
import { ThemeProvider } from "@/components/ThemeProvider";
import { ToastProvider } from "@/components/Toast";

// One family, optical sizing on: Inter tightens itself at heading sizes, so the
// app reads as one voice instead of a "display font + body font" template.
// Bundled from @fontsource packages rather than fetched from Google at build
// time, so builds never depend on Google Fonts' response format or availability.
const sans = localFont({
  src: "../node_modules/@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2",
  weight: "100 900",
  variable: "--font-sans",
  display: "swap",
});
const mono = localFont({
  src: [
    { path: "../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2", weight: "400" },
    { path: "../node_modules/@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2", weight: "500" },
  ],
  variable: "--font-mono",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: "#F4F4F2",
};

export const metadata: Metadata = {
  title: "CR Dental Care",
  description: "Practice software for CR Dental Care, Chennai",
  robots: { index: false, follow: false },
};

// Applied before hydration to avoid a flash of the wrong theme.
const themeScript = `(function(){try{if(localStorage.getItem('dental_os_theme')==='dark')document.documentElement.classList.add('dark');}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${sans.variable} ${mono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans">
        <ThemeProvider>
          <ToastProvider>
            <NavShell>{children}</NavShell>
          </ToastProvider>
        </ThemeProvider>
        <SpeedInsights />
      </body>
    </html>
  );
}
