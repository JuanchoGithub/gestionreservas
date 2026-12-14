import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // These ship native internals and must not be bundled by Next.
  serverExternalPackages: ["@libsql/client", "libsql"],
};

export default nextConfig;
