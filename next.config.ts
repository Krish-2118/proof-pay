import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The bundled demo samples run through this file, which is read from disk.
  outputFileTracingIncludes: { "/*": ["./checks/harness.cjs"] },
};

export default nextConfig;
