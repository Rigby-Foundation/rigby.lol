import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@rigby/ui", "@rigby/auth"],
};

export default nextConfig;
