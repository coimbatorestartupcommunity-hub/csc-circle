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
    "/api/admin/community-data/export": ["./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans*.ttf"],
    // Receipt, invoice, financial-report and agreement PDFs read their fonts and the logo from disk. They are built by the admin
    // routes and by the notification dispatcher (which several API routes and server actions call), so trace them for
    // every server route that can run it.
    "/api/**": ["./public/fonts/documents/*.ttf", "./public/fonts/agreements/Caveat.ttf", "./public/brand/csc-circle-seal.png", "./public/brand/csc-icon.png", "./public/brand/documents/*.png", "./public/brand/outlier-logo.png"],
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
        { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://va.vercel-scripts.com https://sdk.cashfree.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.supabase.co https://images.unsplash.com https://*.googleusercontent.com https://lh3.googleusercontent.com https://*.cashfree.com; font-src 'self' data:; connect-src 'self' https://*.supabase.co https://va.vercel-scripts.com https://vitals.vercel-insights.com https://api.cashfree.com https://sandbox.cashfree.com https://*.cashfree.com https://api.github.com/repos/coimbatorestartupcommunity-hub/csc-circle/; frame-src 'self' blob: https://*.cashfree.com; object-src 'self' blob:; frame-ancestors 'self';" },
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
      // The member area lives under /profile. Old links and bookmarks keep working.
      { source: "/member/profile", destination: "/profile/account", permanent: true },
      { source: "/member/startup", destination: "/profile/startups", permanent: true },
      { source: "/member/consultations", destination: "/profile", permanent: true },
      { source: "/member/resume", destination: "/profile", permanent: true },
      { source: "/profile/startup", destination: "/profile/startups", permanent: true },
      { source: "/profile/settings/security", destination: "/profile/settings#change-password", permanent: true },
      { source: "/app/events/my-passes", destination: "/profile/events", permanent: true },
      // Pages that no longer exist.
      { source: "/profile/consultations", destination: "/contact", permanent: true },
      { source: "/profile/resume", destination: "/profile", permanent: true },
      { source: "/updates/:path*", destination: "/events", permanent: true },
      { source: "/resources/:path*", destination: "/", permanent: true },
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
      { source: "/events/check-in", destination: "/events/google-meet/check-in", permanent: true },
      // Links in older confirmation emails.
      { source: "/events/meet-access/:token", destination: "/events/google-meet/check-in?token=:token", permanent: false },
      // The first online meeting was announced under another address.
      { source: "/events/csc-first-online-google-meet", destination: "/events/csc-joint-online-meeting", permanent: true },
      // Admin pages that were merged into others. Old links and bookmarks keep working.
      { source: "/admin/email-preview", destination: "/admin/studio?view=emails", permanent: true },
      { source: "/admin/agreements/preview", destination: "/admin/studio?view=agreements", permanent: true },
      { source: "/admin/content", destination: "/admin/website-texts", permanent: true },
      { source: "/admin/updates/:path*", destination: "/admin/website-texts", permanent: true },
      { source: "/admin/resources/:path*", destination: "/admin", permanent: true },
      { source: "/admin/consultations/:path*", destination: "/admin/messages", permanent: true },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
