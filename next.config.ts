import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // These ship native internals and must not be bundled by Next.
  serverExternalPackages: ["postgres", "@electric-sql/pglite"],
};

export default nextConfig;
