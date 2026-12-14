import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // When this build was made, for "live since" on the /admin status page.
  env: { BUILT_AT: new Date().toISOString() },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
