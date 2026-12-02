import { stripAppBasePath } from "@/lib/app-base-path";

const hotelGuestCallbackPaths = new Set(["/hotel-reservations/start", "/hotel-reservations/guest", "/hotel-reservations/claims"]);

/** Accepts an internal, same-origin customer return path and rejects unsafe or unsupported callbacks. */
export function safeCustomerPhoneLoginCallback(
  value: unknown,
  locale: string,
  currentOrigin: string,
  fallback: string,
): string {
  if (typeof value !== "string" || value.length < 1 || value.length > 2048 || value.includes("\\")
    || /[\u0000-\u001f\u007f-\u009f]/.test(value)) return fallback;
  const isLocalPath = value.startsWith("/") && !value.startsWith("//");
  const isHttpUrl = /^https?:\/\//i.test(value);
  if (!isLocalPath && !isHttpUrl) return fallback;
  try {
    const parsed = new URL(value, currentOrigin);
    if (parsed.origin !== currentOrigin || parsed.username || parsed.password || parsed.searchParams.has("token")
      || parsed.hash.toLowerCase().includes("token=") || /%(?:2f|5c)/i.test(parsed.pathname)) return fallback;
    const pathname = stripAppBasePath(parsed.pathname);
    const localeRoot = `/${locale}`;
    const hasLocalePrefix = pathname === localeRoot || pathname.startsWith(`${localeRoot}/`);
    if (!hasLocalePrefix && locale !== "fa") return fallback;
    const localizedPath = hasLocalePrefix ? pathname.slice(localeRoot.length) || "/" : pathname;
    if (localizedPath === "/login" || localizedPath.startsWith("/login/")
      || localizedPath === "/register" || localizedPath.startsWith("/register/")) return fallback;
    if (localizedPath === "/hotel-reservations/start" && (parsed.search || parsed.hash)) return fallback;
    if (localizedPath.startsWith("/hotel-reservations/")) {
      const suffix = localizedPath.slice("/hotel-reservations".length);
      if (!hotelGuestCallbackPaths.has(localizedPath) && !/^\/[A-Za-z0-9_-]{1,120}\/[A-Za-z0-9_-]{1,120}$/.test(suffix)) return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch { return fallback; }
}
