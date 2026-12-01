import type { NextConfig } from 'next';
import path from 'node:path';

/**
 * Labib's site is plain static files (`out/`) that nginx serves: no server, no image optimizer, no runtime.
 * `trailingSlash` writes every page as `<route>/index.html`, which nginx's `try_files $uri $uri/` finds without rules.
 * The root is the repository's, so the pages can read docs/legal and use @labib/avatar's faces and @labib/brand.
 */
const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: { unoptimized: true },
  devIndicators: false,
  poweredByHeader: false,
  turbopack: { root: path.join(__dirname, '..', '..') },
  // one 404 page for both languages (the site has a root layout per language)
  experimental: { globalNotFound: true },
};

export default config;
