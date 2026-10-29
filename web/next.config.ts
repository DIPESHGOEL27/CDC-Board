import type { NextConfig } from "next";

// Every page is per-user and behind sign-in, so cached rendering (cacheComponents /
// partialPrefetching) would add Suspense requirements without any benefit.
const nextConfig: NextConfig = {
  poweredByHeader: false,
};

export default nextConfig;
