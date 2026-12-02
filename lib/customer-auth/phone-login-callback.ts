import { stripAppBasePath } from "@/lib/app-base-path";

const hotelGuestCallbackPaths = new Set(["/hotel-reservations/start", "/hotel-reservations/guest", "/hotel-reservations/claims"]);
const reservationStartQueryKeys = new Set(["property", "checkIn", "checkOut", "adults", "guests", "children", "childAges"]);

function normalizedReservationStartCallback(pathname: string, searchParams: URLSearchParams): string | null {
  const entries = [...searchParams.entries()];
  if (entries.some(([key]) => !reservationStartQueryKeys.has(key))
    || new Set(entries.map(([key]) => key)).size !== entries.length) return null;

  const property = searchParams.get("property") ?? "";
  const checkIn = searchParams.get("checkIn") ?? "";
  const checkOut = searchParams.get("checkOut") ?? "";
  const adults = searchParams.get("adults") ?? "";
  const guests = searchParams.get("guests") ?? "";
  const children = searchParams.get("children") ?? "";
  const childAges = searchParams.get("childAges");
  const validDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  };
  if (!/^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/.test(property)
    || !validDate(checkIn) || !validDate(checkOut) || checkOut <= checkIn
    || !/^(?:[1-9]|1[0-2])$/.test(adults) || guests !== adults
    || !/^(?:0|[1-8])$/.test(children)) return null;

  const childCount = Number(children);
  let ages: string[] = [];
  if (childCount > 0) {
    if (childAges === null) return null;
    ages = childAges.split(",");
    if (ages.length !== childCount || ages.some(age => !/^\d{1,2}$/.test(age) || Number(age) > 17)) return null;
  } else if (childAges !== null) return null;

  const canonical = new URLSearchParams();
  canonical.set("property", property);
  canonical.set("checkIn", checkIn);
  canonical.set("checkOut", checkOut);
  canonical.set("adults", adults);
  canonical.set("guests", guests);
  canonical.set("children", children);
  if (childCount) canonical.set("childAges", ages.join(","));
  return `${pathname}?${canonical.toString()}`;
}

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
    if (localizedPath === "/hotel-reservations/start") {
      if (parsed.hash) return fallback;
      const resumePath = normalizedReservationStartCallback(parsed.pathname, parsed.searchParams);
      if (!resumePath) return fallback;
      return resumePath;
    }
    if (localizedPath.startsWith("/hotel-reservations/")) {
      const suffix = localizedPath.slice("/hotel-reservations".length);
      if (!hotelGuestCallbackPaths.has(localizedPath) && !/^\/[A-Za-z0-9_-]{1,120}\/[A-Za-z0-9_-]{1,120}$/.test(suffix)) return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch { return fallback; }
}
