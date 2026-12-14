import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Static drive UI; no image optimization needed for MJPEG <img> feeds.
  reactStrictMode: true,
};

export default nextConfig;
