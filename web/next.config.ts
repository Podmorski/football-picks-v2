import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Server-capable output is required for the request-time auth proxy and login
  // endpoints. Ordinary pages remain statically prerendered.
  trailingSlash: true,
  images: { unoptimized: true },
};

export default nextConfig;
