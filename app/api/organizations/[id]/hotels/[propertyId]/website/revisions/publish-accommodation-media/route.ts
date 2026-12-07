import { z } from "zod";
import type { NextRequest } from "next/server";
import { HotelWebsiteManagementService } from "@/lib/hotel/content/hotel-website-management.service";
import { websiteMutation, type WebsiteManagementParams } from "@/lib/hotel/content/hotel-website-management-api";

type Context = { params: Promise<WebsiteManagementParams> };
const service = new HotelWebsiteManagementService();
const schema = z.object({ media: z.array(z.any()), expectedPublicationId: z.string().optional(), note: z.string().trim().max(1000).optional() }).strict();

export function POST(request: NextRequest, { params }: Context) {
  return websiteMutation(request, params, ({ principal, scope, idempotencyKey }, _route, body) => {
    const { media, expectedPublicationId, note } = schema.parse(body);
    return service.publishAccommodationMedia(principal, scope, media, expectedPublicationId, note, idempotencyKey!);
  });
}