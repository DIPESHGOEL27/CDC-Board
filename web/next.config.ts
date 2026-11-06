import type { NextConfig } from "next";

// Every page is per-user and behind sign-in, so cached rendering (cacheComponents /
// partialPrefetching) would add Suspense requirements without any benefit.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Room lists are read with unpdf (pdf.js): loaded from node_modules as published, the same module the tests run.
  serverExternalPackages: ["unpdf"],
};

export default nextConfig;
