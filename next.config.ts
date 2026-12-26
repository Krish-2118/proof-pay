import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The bundled demo samples read these from disk.
  outputFileTracingIncludes: { "/*": ["./checks/harness.cjs", "./checks/samples/*"] },
};

export default nextConfig;
