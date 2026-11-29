import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Dental OS", short_name: "Dental OS", start_url: "/", display: "standalone",
    background_color: "#f6f6f4", theme_color: "#f6f6f4", orientation: "any",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }],
  };
}
