import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["playwright", "handlebars", "@sparticuz/chromium"],
  devIndicators: false,
  // History was renamed Posts, Speaker kit was renamed Document templates
  async redirects() {
    return [
      { source: "/history", destination: "/posts", permanent: true },
      { source: "/speaker-kit", destination: "/document-templates", permanent: true },
      // the template library moved to Posts → Templates (single templates still open at /library/<id>)
      { source: "/library", destination: "/posts?tab=templates", permanent: true },
    ];
  },
  // shipped defaults read at runtime (lib/storage.ts); on Vercel they must be bundled with the functions
  outputFileTracingIncludes: {
    "/*": [
      "./brands/**/*", "./config/**/*", "./prompts/**/*", "./templates/**/*", "./assets/**/*", "./reference-designs/**/*",
      // icons drawn into designs (lib/icons.ts reads them from node_modules at runtime)
      "./node_modules/lucide-static/icons/*.svg",
      "./node_modules/simple-icons/icons/{x,mastodon,instagram,facebook,github,youtube,tiktok,threads,bluesky}.svg",
    ],
    // routes that render screenshots (lib/export.ts): serverless Chromium, and all of Playwright (it reads data files
    // such as playwright-core/browsers.json at runtime, which file tracing misses)
    ...Object.fromEntries(
      ["/api/export", "/api/audit", "/api/generate", "/api/designs/*/thumb", "/api/designs/*/zip", "/api/merch/print", "/api/merch/badges"].map((r) => [
        r,
        ["./node_modules/@sparticuz/chromium/**", "./node_modules/playwright-core/**", "./node_modules/playwright/**"],
      ]),
    ),
  },
  // the shared link (ngrok, or a Cloudflare quick tunnel) opens the dev server from another address
  allowedDevOrigins: ["*.ngrok-free.app", "*.ngrok-free.dev", "*.ngrok.app", "*.ngrok.dev", "*.trycloudflare.com"],
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"] },
    },
  },
};

export default nextConfig;
