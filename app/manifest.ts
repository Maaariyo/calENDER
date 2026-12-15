import type { MetadataRoute } from "next";

// Static export: the manifest is written once at build time.
export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Groupy",
    short_name: "Groupy",
    description: "One calendar for your people: couples, flatmates, families and friend groups of up to 6.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#000000",
    theme_color: "#000000",
    categories: ["productivity", "lifestyle"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Calendar", short_name: "Calendar", description: "See everyone's plans", url: "/calendar/", icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] },
      { name: "Lists", short_name: "Lists", description: "To-dos and groceries", url: "/lists/", icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] },
    ],
  };
}
