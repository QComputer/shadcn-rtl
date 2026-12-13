import type { NextConfig } from "next";
import { resolveAppBasePath } from "./lib/app-base-path";
import { resolveBuildRevision } from "./scripts/build/deployment-revision";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const appBasePath = resolveAppBasePath();
const appBuildRevision = resolveBuildRevision();
if (!appBuildRevision) {
  console.warn("Build source revision is unknown; runtime health will report revision=null.");
}
// The disposable Damoon acceptance runner gets a unique Next output directory
// so its dev server cannot race another checkout or a shared local server.
const damoonLocalE2eDistDir = process.env.DAMOON_NEXT_DIST_DIR;
if (damoonLocalE2eDistDir && !/^\.next-damoon-e2e-[a-f0-9]{16}$/.test(damoonLocalE2eDistDir)) {
  throw new Error("DAMOON_NEXT_DIST_DIR must use the isolated Damoon E2E directory format.");
}
// Next expects hostname patterns here, not a full URL (scheme or port).
function configuredDevelopmentHost() {
  try { return new URL(process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").hostname; }
  catch { return "localhost"; }
}

const nextConfig: NextConfig = {
  ...(damoonLocalE2eDistDir ? { distDir: damoonLocalE2eDistDir } : {}),
  experimental: {
    cpus: 2,
    staticGenerationMaxConcurrency: 2,
  },
  // RunFlare prebuild requires a successful independent exact-SHA CI typecheck.
  // Vercel and ordinary builds always retain Next's built-in TypeScript check.
  typescript: {
    ignoreBuildErrors: process.env.RUNFLARE_SKIP_DUPLICATE_TYPECHECK === "1" && !process.env.VERCEL,
  },
  basePath: appBasePath || undefined,
  // Only a 12-character, non-sensitive source revision is embedded in the
  // build. Next config `env` values are bundled, so no runtime secrets belong here.
  env: {
    NEXT_PUBLIC_APP_BASE_PATH: appBasePath,
    APP_BUILD_REVISION: appBuildRevision.slice(0, 12),
  },
  allowedDevOrigins: [
    "192.168.1.6",
    ...(process.env.CI === "true" && process.env.DAMOON_E2E_ENABLED === "1" ? ["damoon-hotel.ir"] : []), // Exact synthetic host, only in isolated browser CI.
    "*.localtest.me",
    configuredDevelopmentHost(),
  ],
  logging: {
    incomingRequests: {
      ignore: [/^\/api\/integrations\/inoti\/ussd(?:\/|$)/],
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      ...["/", "/:locale"].flatMap((source) => [
        {
          source,
          has: [{ type: "host" as const, value: "^(?:www\\.)?(?:akashoes\\.ir|fastfood13\\.ir)$" }],
          headers: [
            { key: "X-Frame-Options", value: "ALLOW-FROM https://bazarbaaz.ir" },
            { key: "Content-Security-Policy", value: "frame-ancestors https://bazarbaaz.ir https://www.bazarbaaz.ir" },
          ],
        },
        {
          source,
          has: [{ type: "host" as const, value: "^(?:www\\.)?damoon-hotel\\.ir$" }],
          headers: [
            { key: "X-Frame-Options", value: "ALLOW-FROM https://bazarbaaz.ir" },
          ],
        },
      ]),
      {
        source: "/damoon-front/:path*",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; style-src 'self'; font-src 'self'; script-src 'self'; connect-src 'self'; frame-src https://andarama.bazarbaaz.ir; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'self'" }],
      },
    ];
  },
};

if (process.env.BAZARBAAZ_BUILD_CACHE === "off") {
  nextConfig.webpack = (config, { dev }) => {
    if (!dev) {
      config.cache = false;
    }
    return config;
  };
}

export default nextConfig;
