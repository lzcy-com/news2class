import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  ...(process.env.N2C_LAUNCH === "1" ? {distDir: ".next-launch", typescript: {tsconfigPath:"tsconfig.launch.json"}} : {}),
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ["linkedom", "@mozilla/readability", "msedge-tts"],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
