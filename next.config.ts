import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  turbopack: { root: process.cwd() },
  // Development only: lets a second test account run at 127.0.0.1 next to localhost.
  allowedDevOrigins: ["127.0.0.1"],
  // Road pages read the data file on the server.
  // Road pages and preview images read the data file and fonts on the server.
  outputFileTracingIncludes: {
    // Only the small files: road squares are fetched from the site's static files.
    "/road/[id]": ["./public/data/us/index.json", "./public/data/us/road-cells.json", "./public/data/us/moved.json"],
    "/road/[id]/opengraph-image": ["./public/data/us/index.json", "./public/data/us/road-cells.json", "./assets/fonts/*.ttf"],
    "/opengraph-image": ["./public/data/us/index.json", "./assets/fonts/*.ttf"],
    "/about": ["./public/data/us/index.json"],
    "/best-driving-roads": ["./public/data/us/states.json"],
    "/best-driving-roads/[state]": ["./public/data/us/states.json"],
    "/best-driving-roads/[state]/opengraph-image": ["./public/data/us/states.json", "./assets/fonts/*.ttf"],
    "/api/road-names": ["./public/data/us/moved.json", "./public/data/us/road-names/*.json"],
  },
  // OpenFreeMap's street tiles through this site, for browsers whose blocker
  // blocks them (11.80, lib/mapStyle.ts). Used only when they're blocked.
  async rewrites() {
    return [
      { source: "/streets", destination: "https://tiles.openfreemap.org/planet" },
      { source: "/streets/:path*", destination: "https://tiles.openfreemap.org/planet/:path*" },
    ];
  },
  async headers() {
    return [
      {
        source: "/data/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=3600, stale-while-revalidate=86400" }],
      },
      {
        // Road pages are the same for everyone and change only with the road
        // data, which comes with a deploy (and a deploy empties the CDN). Only
        // Vercel's CDN reads this header; browsers still ask every time (12.8).
        source: "/road/:id",
        headers: [{ key: "Vercel-CDN-Cache-Control", value: "public, s-maxage=86400, stale-while-revalidate=86400" }],
      },
      // Profile and group pages hold only what a signed-out visitor sees, so
      // the CDN keeps them for the minute their lookup used to be saved (12.8).
      ...["/u/:username", "/g/:id"].map((source) => ({
        source,
        headers: [{ key: "Vercel-CDN-Cache-Control", value: "public, s-maxage=60" }],
      })),
    ];
  },
};

export default nextConfig;
