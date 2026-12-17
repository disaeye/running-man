/** @type {import('next').NextConfig} */
const nextConfig = {
  // Build output directory. `next start` reads its chunk manifest once at boot
  // and never re-reads it, so replacing the directory a running server is
  // serving from leaves that process advertising chunk files that no longer
  // exist: the HTML still loads, every /_next/static request 500s, and the page
  // renders with no CSS at all. Every producer therefore builds into its own
  // directory and swaps it in only after the build succeeds.
  //   production   .next        (scripts/deploy-web.sh swaps this atomically)
  //   gates / e2e  .next-gate   (scripts/run_gates.py)
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: {
    // This host has 3.7GB RAM total. Keep build-time memory in check so
    // `next build` does not OOM: webpackMemoryOptimizations lowers peak
    // memory (slightly slower builds), memoryBasedWorkersCount scales
    // parallel workers with free memory.
    webpackMemoryOptimizations: true,
    memoryBasedWorkersCount: true,
    optimizePackageImports: [
      "lucide-react",
      "radix-ui",
      "@shared/api/generated/clients",
      "@shared/api/generated/model",
    ],
  },
  async headers() {
    // HTML documents and RSC payloads are served from the same URL with
    // different Vary variants (rsc, next-router-prefetch, ...). CDNs that
    // ignore those Vary headers (e.g. EdgeOne) cache one variant and serve
    // it for the other, so a /login navigation can receive a RSC Flight
    // payload instead of HTML. Mark document responses uncacheable so the
    // CDN always revalidates against the origin. Static assets under
    // /_next/static keep their default immutable caching.
    return [
      ...["/api/:path*", "/auth/:path*", "/webhooks/:path*"].map((source) => ({
        // The API is proxied through Vercel external rewrites. Never let the
        // Vercel CDN cache authenticated API/SSE responses.
        source,
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
          { key: "x-vercel-enable-rewrite-caching", value: "0" },
        ],
      })),
      {
        // Map tiles are immutable raster images; long-cache them at the CDN.
        source: "/tiles/:path*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800, immutable" },
        ],
      },
      {
        source: "/((?!_next/static|_next/image|favicon\\.ico|tiles/).*)",
        headers: [
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
  async rewrites() {
    // Backend is reached via server-side rewrite (same-origin from the
    // browser's perspective), so prefer the private server-only API_URL and
    // avoid baking the backend address into the client bundle. NEXT_PUBLIC_API_URL
    // is kept as a fallback for the existing systemd deployment's .env.
    const backend = process.env.API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:31001";
    return [
      { source: "/api/:path*", destination: `${backend}/api/:path*` },
      { source: "/auth/:path*", destination: `${backend}/auth/:path*` },
      { source: "/webhooks/:path*", destination: `${backend}/webhooks/:path*` },
    ];
  },
  async redirects() {
    return [
      { source: "/plan", destination: "/training", permanent: true },
      { source: "/calendar/full", destination: "/training", permanent: true },
      { source: "/health", destination: "/analysis?tab=load", permanent: true },
      { source: "/trends", destination: "/analysis?tab=load", permanent: true },
      { source: "/data", destination: "/me?section=data", permanent: true },
      { source: "/export", destination: "/me?section=data", permanent: true },
      { source: "/performance", destination: "/analysis", permanent: true },
      { source: "/gear", destination: "/me?section=gear", permanent: true },
      { source: "/library", destination: "/me?section=data", permanent: true },
    ];
  },
};

module.exports = nextConfig;
