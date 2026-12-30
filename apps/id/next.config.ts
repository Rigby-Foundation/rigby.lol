import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@rigby/ui"],
  serverExternalPackages: ["pg"],
};

export default nextConfig;
