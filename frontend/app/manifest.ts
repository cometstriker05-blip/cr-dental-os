import type { MetadataRoute } from "next";

// Lets the front desk install the app on a tablet or phone home screen, and is
// what the Android app (a Trusted Web Activity built with PWABuilder) is made from.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "CR Dental Care",
    short_name: "CR Dental",
    description: "Practice software for CR Dental Care, Chennai",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#F4F4F2",
    theme_color: "#F4F4F2",
    categories: ["medical", "business", "productivity"],
    icons: [
      { src: "/app-icon/192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/app-icon/512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/app-icon/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    shortcuts: [
      { name: "Today", url: "/", icons: [{ src: "/app-icon/192.png", sizes: "192x192" }] },
      { name: "Appointments", url: "/appointments", icons: [{ src: "/app-icon/192.png", sizes: "192x192" }] },
      { name: "New patient", url: "/patients?new=1", icons: [{ src: "/app-icon/192.png", sizes: "192x192" }] },
    ],
  };
}
