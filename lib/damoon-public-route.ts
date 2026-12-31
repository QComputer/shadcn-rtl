const DAMOON_HOST = /^(?:www\.)?damoon-hotel\.ir\.?(:\d{1,5})?$/i;

const PUBLIC_PATHS = new Set([
  "/",
  "/rooms",
  "/attractions",
  "/attractions/museum-archaeology",
  "/attractions/grand-mosque",
  "/attractions/atabakan-mosque",
  "/attractions/do-khatun-shrine",
  "/attractions/mellat-park",
  "/attractions/chaleshtar-castle",
  "/attractions/gerdab-ben",
  "/attractions/zaman-khan-bridge",
  "/rooms/vip-suite",
  "/rooms/standard-room",
  "/rooms/studio-suite",
  "/rooms/vip",
  "/rooms/single-room",
  "/rooms/fourth-floor-suite",
  "/rooms/single",
  "/rooms/double",
  "/rooms/twin",
  "/rooms/suite-3-person",
  "/rooms/suite-4-person",
  "/rooms/suite-5-person",
  "/rooms/royal-apartment",
  "/rooms/suite",
  "/rooms/suite-3-bed",
  "/rooms/suite-4-5-bed",
  "/restaurant",
  "/cafe",
  "/facilities",
  "/gallery",
  "/about",
  "/contact",
  "/policies",
  "/virtual-tour",
  // Public, request-only entry. The standalone bundle enforces the booking gate.
  "/hotel-reservations/start",
]);

const PUBLIC_STATIC_ASSETS = new Set([
  "/damoon-front/vendor/leaflet/LICENSE",
]);

export type DamoonPublicRoute =
  | { kind: "rewrite"; pathname: "/damoon-front/index.html" }
  | { kind: "asset"; pathname: string }
  | { kind: "redirect"; pathname: "/" }
  | { kind: "robots"; body: string }
  | { kind: "not-found" }
  | { kind: "no-content" };

/** Public redirects must never inherit Next's internal listening port. */
export function damoonPublicHomeUrl(hostHeader: string, search = ""): URL {
  if (!isDamoonHost(hostHeader)) throw new Error("Invalid Damoon public host");
  const target = new URL(`https://${hostHeader}`);
  target.port = "";
  target.pathname = "/";
  target.search = search;
  return target;
}

function isDamoonHost(rawHost: string | null | undefined): boolean {
  if (!rawHost || /[\s/@?#\\]/.test(rawHost)) return false;
  // An explicit loopback development host can exercise the public route locally.
  // Production and test routing retain the fixed public-host allowlist.
  if (process.env.NODE_ENV === "development"
    && /^damoon-local\.localhost:\d{1,5}$/i.test(rawHost)
    && rawHost.toLowerCase() === process.env.DAMOON_LOCAL_PUBLIC_HOST?.toLowerCase()) return true;
  const match = rawHost.match(DAMOON_HOST);
  if (!match) return false;
  const portText = match[1]?.slice(1);
  if (portText && (Number(portText) < 1 || Number(portText) > 65535)) return false;
  return true;
}

function normalizedPath(pathname: string): string | null {
  if (!pathname.startsWith("/") || /[%\\?#]/.test(pathname)) return null;
  const trimmed = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (/^\/(fa|en|ar)$/.test(trimmed)) return "/";
  return trimmed.replace(/^\/(fa|en|ar)(?=\/)/, "");
}

/** Matches only public, read-only routes on an actual Damoon Host header. */
export function resolveDamoonPublicRoute(input: {
  hostHeader: string | null | undefined;
  pathname: string;
  method: string;
}): DamoonPublicRoute | null {
  if (!isDamoonHost(input.hostHeader)) return null;

  const method = input.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return null;

  if (!input.pathname.startsWith("/") || /[%\\?#]/.test(input.pathname)) return null;
  const rawPath = input.pathname.length > 1 ? input.pathname.replace(/\/+$/, "") : input.pathname;
  if (rawPath === "/fa/damoon-hotel") return { kind: "redirect", pathname: "/" };
  if (rawPath === "/robots.txt") {
    return { kind: "robots", body: "User-agent: *\nDisallow: /\n" };
  }
  if (rawPath === "/sitemap.xml") return { kind: "not-found" };
  if (rawPath === "/favicon.ico") return { kind: "no-content" };
  if (PUBLIC_STATIC_ASSETS.has(rawPath)) {
    return { kind: "asset", pathname: rawPath };
  }
  if (rawPath.startsWith("/damoon-front/") && !rawPath.includes("..")) {
    return { kind: "asset", pathname: rawPath };
  }
  const path = normalizedPath(rawPath);
  if (!path) return null;
  if (!PUBLIC_PATHS.has(path)) return null;

  return { kind: "rewrite", pathname: "/damoon-front/index.html" };
}
