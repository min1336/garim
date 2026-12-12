import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The T3N SDK ships a WASM component that must stay a server-side require.
  serverExternalPackages: ["@terminal3/t3n-sdk", "@terminal3/t3n-client"],
};

export default nextConfig;
