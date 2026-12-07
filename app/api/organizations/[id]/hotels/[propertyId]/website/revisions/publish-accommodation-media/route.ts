import { z } from "zod";
import type { NextRequest } from "next/server";
import { HotelWebsiteManagementService } from "@/lib/hotel/content/hotel-website-management.service";
import { websiteMutation, type WebsiteManagementParams } from "@/lib/hotel/content/hotel-website-management-api";

type Context = { params: Promise<WebsiteManagementParams> };
const service = new HotelWebsiteManagementService();
const schema = z.object({ media: z.array(z.any()), note: z.string().trim().max(1000).optional() }).strict();

export function POST(request: NextRequest, { params }: Context) {
  return websiteMutation(request, params, ({ principal, scope, idempotencyKey }, _route, body) => {
    const { media, note } = schema.parse(body);
    return service.publishAccommodationMedia(principal, scope, media, note, idempotencyKey!);
  });
}