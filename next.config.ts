import type { NextConfig } from 'next';
const config: NextConfig = {
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ['@remotion/bundler', '@remotion/renderer'],
};
export default config;
