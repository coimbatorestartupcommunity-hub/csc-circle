import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  images: {
    formats: ["image/avif", "image/webp"],
    localPatterns: [
      {
        pathname: "/api/**",
      },
      {
        pathname: "/**",
        search: "",
      },
    ],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.googleusercontent.com",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      {
        protocol: "https",
        hostname: "*.supabase.co",
      },
    ],
  },
  outputFileTracingIncludes: {
    "/api/member/resume/pdf": ["./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans*.ttf"],
    "/api/admin/community-data/export": [
      "./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans*.ttf",
      "./node_modules/@fontsource/noto-sans-tamil/files/noto-sans-tamil-tamil-*.woff2",
      "./public/brand/csc-logo.png",
    ],
    // Receipt, invoice and financial-report PDFs read their fonts and the logo from disk. They are built by the admin
    // routes and by the notification dispatcher (which several API routes and server actions call), so trace them for
    // every server route that can run it.
    "/api/**": ["./public/fonts/documents/*.ttf", "./public/brand/csc-circle-seal.png", "./public/brand/csc-icon.png", "./public/brand/documents/*.png", "./public/brand/outlier-logo.png"],
    "/admin/**": ["./public/fonts/documents/*.ttf", "./public/brand/csc-circle-seal.png", "./public/brand/csc-icon.png", "./public/brand/documents/*.png"],
    "/auth/**": ["./public/fonts/documents/*.ttf", "./public/brand/csc-circle-seal.png", "./public/brand/csc-icon.png", "./public/brand/documents/*.png"],
  },
  async headers() {
    return [
      { source: "/:path*", headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://va.vercel-scripts.com https://sdk.cashfree.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.supabase.co https://images.unsplash.com https://*.googleusercontent.com https://lh3.googleusercontent.com https://*.cashfree.com; font-src 'self' data:; connect-src 'self' https://*.supabase.co https://va.vercel-scripts.com https://vitals.vercel-insights.com https://api.cashfree.com https://sandbox.cashfree.com https://*.cashfree.com; frame-src 'self' blob: https://*.cashfree.com; object-src 'self' blob:; frame-ancestors 'self';" },
      ] },
      { source: "/images/:path*", headers: [
        { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
      ] },
      { source: "/brand/:path*", headers: [
        { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
      ] },
      { source: "/posters/:path*", headers: [
        { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
      ] },
      { source: "/fonts/:path*", headers: [
        { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
      ] },
      { source: "/auth/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "private, no-store" }] },
    ];
  },
  async redirects() {
    return [
      {
        source: "/member/profile",
        destination: "/profile/account",
        permanent: true,
      },
      {
        source: "/member",
        destination: "/profile",
        permanent: true,
      },
      {
        source: "/member/:path*",
        destination: "/profile/:path*",
        permanent: true,
      },
      {
        source: "/profile/profile",
        destination: "/profile/account",
        permanent: true,
      },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
