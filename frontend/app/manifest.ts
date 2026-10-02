import type { MetadataRoute } from "next";

// Lets the front desk install the app on a tablet or phone home screen.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CR Dental Care",
    short_name: "CR Dental",
    description: "Practice software for CR Dental Care, Chennai",
    start_url: "/",
    display: "standalone",
    background_color: "#F4F4F2",
    theme_color: "#F4F4F2",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
