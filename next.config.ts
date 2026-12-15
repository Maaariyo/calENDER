import type { NextConfig } from "next";

// Static export: `npm run build` writes plain HTML/JS/CSS to out/. The same folder is the web host's
// site and the Android/iOS apps' bundled web assets (Capacitor webDir). trailingSlash makes every page
// a folder with index.html, which works on any static host and inside the native apps.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  reactStrictMode: true,
  images: { unoptimized: true },
};

export default nextConfig;
