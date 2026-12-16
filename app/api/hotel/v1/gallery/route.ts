import { getPublicHotelGallery } from "@/lib/hotel/management/hotel-gallery-public.service";
import { publicHotelJson } from "@/lib/hotel/public-api-http";

export async function GET(request: Request) {
  const values = new URL(request.url).searchParams.getAll("propertySlug");
  if (values.length !== 1 || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(values[0])) return publicHotelJson({ error: "Invalid property" }, 400);
  try {
    const result = await getPublicHotelGallery(request.headers.get("host"), values[0]);
    return result ? publicHotelJson(result) : publicHotelJson({ error: "Not found" }, 404);
  } catch {
    return publicHotelJson({ error: "Temporarily unavailable" }, 503);
  }
}
