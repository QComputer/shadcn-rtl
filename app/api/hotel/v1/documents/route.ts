import { z } from "zod";
import { ApiError, jsonError, requireAuthSession, requireSameOriginMutation } from "@/lib/api-guards";
import { readBoundedJson } from "@/lib/security/bounded-json";
import { resolveHotelTenantForHost } from "@/lib/hotel/services/hotel-publication.service";
import { checkHotelGuestRequestRateLimit } from "@/lib/hotel/guest-request-rate-limit.server";
import { readHotelRequestDocument, readOwnedHotelDocument } from "@/lib/hotel/documents/projection.server";
import { renderHotelDocumentHtml, renderHotelDocumentPdf } from "@/lib/hotel/documents/render.server";
import { PdfCapacityError } from "@/lib/documents/chromium-pdf.server";

export const runtime = "nodejs";
const common = { locale: z.enum(["fa", "en", "ar"]), format: z.enum(["pdf", "html"]) };
const input = z.discriminatedUnion("kind", [
  z.object({ ...common, kind: z.literal("request"), reference: z.string().regex(/^[A-Za-z0-9_-]{43}$/), trackingToken: z.string().regex(/^(?:l\.)?[A-Za-z0-9_-]{43}$/) }).strict(),
  z.object({ ...common, kind: z.literal("owned"), reservationId: z.string().min(1).max(120) }).strict(),
]);
const privateHeaders = { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" };
export async function POST(request: Request) {
  try {
    requireSameOriginMutation(request);
    const body = input.parse(await readBoundedJson(request, { maxBytes: 2048 }));
    const host = request.headers.get("host");
    const tenant = await resolveHotelTenantForHost(host);
    if (!tenant) throw new ApiError(404, "Document not found");
    const rate = await checkHotelGuestRequestRateLimit({ organizationId: tenant.organizationId, endpoint: "status" });
    if (rate.storeUnavailable || !rate.allowed) throw new ApiError(rate.storeUnavailable ? 503 : 429, "Document access temporarily unavailable");
    let document;
    if (body.kind === "request") {
      document = await readHotelRequestDocument(body.reference, body.trackingToken, host);
    } else {
      if (process.env.HOTEL_OPERATIONAL_RESERVATIONS_ENABLED !== "1" || process.env.HOTEL_GUEST_PORTAL_ENABLED !== "1") throw new ApiError(404, "Document not found");
      const session = await requireAuthSession(request);
      if (session.user.role !== "CUSTOMER" || session.customerContext?.organizationId !== tenant.organizationId) throw new ApiError(404, "Document not found");
      document = await readOwnedHotelDocument({ reservationId: body.reservationId, userId: session.user.id, organizationId: tenant.organizationId, host });
    }
    if (body.format === "html") return new Response(renderHotelDocumentHtml(document, body.locale), {
      headers: { ...privateHeaders, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'" },
    });
    const pdf = await renderHotelDocumentPdf(document, body.locale);
    const filename = document.reference.replace(/[^A-Za-z0-9_-]/g, "_") + ".pdf";
    return new Response(new Uint8Array(pdf), { headers: { ...privateHeaders, "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${filename}"` } });
  } catch (error) {
    const response = jsonError(error instanceof PdfCapacityError ? new ApiError(503, "Document rendering temporarily unavailable") : error);
    response.headers.set("Cache-Control", privateHeaders["Cache-Control"]);
    return response;
  }
}
