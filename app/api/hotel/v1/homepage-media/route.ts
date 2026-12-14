import { getPublicHomepageMedia } from "@/lib/hotel/management/homepage-media-public.service";
import { publicHotelJson } from "@/lib/hotel/public-api-http";

/**
 * Public, read-only operational homepage media (hero images, hero tours, middle-section
 * gallery and tour, rotation interval).
 *
 * Not behind `HOTEL_WEBSITE_PUBLIC_OPERATIONAL_ENABLED`: that flag gates the Website Studio
 * editorial payload, and homepage media is operational data managed in Hotel Operations. The
 * tenant is resolved from the verified custom-domain Host only — never from a caller-supplied
 * identifier — so one hotel's media can never be read through another's domain.
 */
export async function GET(request: Request) {
  const values = new URL(request.url).searchParams.getAll("propertySlug");
  if (values.length !== 1 || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(values[0])) return publicHotelJson({ error: "Invalid property" }, 400);
  try {
    const result = await getPublicHomepageMedia(request.headers.get("host"), values[0]);
    return result ? publicHotelJson(result) : publicHotelJson({ error: "Not found" }, 404);
  } catch {
    return publicHotelJson({ error: "Temporarily unavailable" }, 503);
  }
}
