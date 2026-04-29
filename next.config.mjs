import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "static.alchemyapi.io",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        port: "",
        pathname: "/**",
      },
    ],
  },
  webpack: (config) => {
    // @account-kit/infra imports hyperliquid from viem/chains but viem 2.30 doesn't export them.
    // Shim: resolve viem/chains to our file; our file re-exports from viem/chains-real (real viem).
    config.resolve.alias = {
      ...config.resolve.alias,
      "viem/chains": path.resolve(__dirname, "lib/viem-chains-shim.ts"),
      "viem/chains-real": path.resolve(__dirname, "node_modules/viem/_esm/chains/index.js"),
    };
    return config;
  },
};

export default nextConfig;
