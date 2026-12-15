import { resolve } from "node:path";
import type { NextConfig } from "next";

const config: NextConfig = {
  turbopack: { root: resolve(__dirname, "..") },
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
