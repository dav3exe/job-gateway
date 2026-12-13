import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // No cacheComponents (Partial Prerendering): its prerendered shells cannot carry the per-request CSP nonce.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // The Content Security Policy is set per request in proxy.ts (it needs a fresh nonce).
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
