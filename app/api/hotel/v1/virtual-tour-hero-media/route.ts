import { getPublicVirtualTourHeroMedia } from "@/lib/hotel/management/virtual-tour-hero-media-public.service";
import { publicHotelJson } from "@/lib/hotel/public-api-http";

/**
 * Public, read-only operational virtual-tour page hero media (hero images, tour URLs,
 * rotation interval).
 *
 * Not behind Website Studio flags: virtual-tour hero media is operational data managed in
 * Hotel Operations. The tenant is resolved from the verified custom-domain Host only.
 */
export async function GET(request: Request) {
  const values = new URL(request.url).searchParams.getAll("propertySlug");
  if (values.length !== 1 || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(values[0])) return publicHotelJson({ error: "Invalid property" }, 400);
  try {
    const result = await getPublicVirtualTourHeroMedia(request.headers.get("host"), values[0]);
    return result ? publicHotelJson(result) : publicHotelJson({ error: "Not found" }, 404);
  } catch {
    return publicHotelJson({ error: "Temporarily unavailable" }, 503);
  }
}
