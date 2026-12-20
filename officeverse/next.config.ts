import path from "node:path";
import type { NextConfig } from "next";

// Every page is per-user and behind sign-in, so the app renders dynamically
// (Cache Components is not enabled; see README "Architecture").
const nextConfig: NextConfig = {
  turbopack: {
    // this app lives inside a larger repository (the Vite prototype + Blender pipeline)
    root: path.join(__dirname),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
