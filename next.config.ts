import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client", "bcrypt", "puppeteer", "puppeteer-extra", "puppeteer-extra-plugin-stealth"],
  reactStrictMode: true,
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'lh3.googleusercontent.com' },
      { protocol: 'https', hostname: 'img.noveltoon.mobi' },
      { protocol: 'https', hostname: 'images.wattpad.com' },
      { protocol: 'https', hostname: '**.static.wattpad.com' },
      { protocol: 'https', hostname: '**.webnovel.com' },
      { protocol: 'https', hostname: '**.blogspot.com' },
      { protocol: 'https', hostname: '**.wp.com' },
      { protocol: 'https', hostname: '**.cdnnd.com' },
      { protocol: 'https', hostname: '**.truyenqqviet.com' },
      { protocol: 'https', hostname: '**.nhatvyvn.com' },
      { protocol: 'http', hostname: '**' },  // Hỗ trợ ảnh HTTP từ scraper
    ],
    localPatterns: [
      {
        pathname: '/api/**',
      },
      {
        pathname: '/uploads/**',
      },
    ],
    // Dùng unoptimized để hỗ trợ ảnh bìa local /uploads/** và ảnh cào đa nguồn trên self-host production không bị lỗi 400
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "font-src 'self' https://fonts.gstatic.com data:",
              "img-src 'self' data: blob: https: http:",
              "media-src 'self' data: blob:",
              "connect-src 'self' https: http://127.0.0.1:* http://localhost:*",
              "frame-ancestors 'self'",
              "base-uri 'self'",
              "form-action 'self' https://accounts.google.com",
            ].join("; "),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
