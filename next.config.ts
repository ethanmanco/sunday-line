import { realpathSync } from "node:fs";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Next would write its own AGENTS.md into the repo each time the dev server starts.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // The real folder: started through a link to it (Windows junction), Next 16.5 stops
  // with "distDirRoot must stay inside the project root".
  turbopack: { root: realpathSync.native(process.cwd()) },
  // Development only: lets a second test account run at 127.0.0.1 next to localhost.
  allowedDevOrigins: ["127.0.0.1"],
  // Titles and share tags always go in the page's <head>. Next adds them later
  // for browsers and waits for them only for link-preview bots, but the CDN keeps
  // one copy of a page for both, so a bot could get a browser's copy.
  htmlLimitedBots: /.*/,
  // The data files and fonts each page reads on the server, when it's asked for
  // (lib/serverData.ts). A file that isn't listed here isn't there. The keys are
  // patterns: "[id]" in one matches nothing, so "*" stands for it.
  outputFileTracingIncludes: {
    // The pages on the map start with the index and the first roads (homeSeed).
    "/{road,u,g,e,messages}/*": ["./public/data/us/index.json", "./public/data/us/top.json"],
    // Only the small files: road squares are fetched from the site's static files.
    "/road/*": ["./public/data/us/road-cells.json", "./public/data/us/moved.json", "./assets/fonts/*.ttf"],
    "/opengraph-image": ["./public/data/us/index.json", "./assets/fonts/*.ttf"],
    "/about": ["./public/data/us/index.json"],
    "/best-driving-roads": ["./public/data/us/states.json", "./assets/fonts/*.ttf"],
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
