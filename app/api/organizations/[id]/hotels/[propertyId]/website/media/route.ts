import type { NextRequest } from "next/server";
import { ApiError, requireSameOriginMutation } from "@/lib/api-guards";
import { createStoredImageFilename, deleteStoredImage, writeStoredImage, MAX_IMAGE_UPLOAD_BYTES } from "@/lib/media-storage";
import { validateRetailHeroUpload } from "@/lib/website-studio/hero-upload.server";
import { HotelWebsiteManagementService } from "@/lib/hotel/content/hotel-website-management.service";
import { websiteRead, type WebsiteManagementParams } from "@/lib/hotel/content/hotel-website-management-api";

type Context = { params: Promise<WebsiteManagementParams> };
const service = new HotelWebsiteManagementService();

export function GET(_request: NextRequest, { params }: Context) {
  return websiteRead(params, ({ principal, scope }) => service.listAvailableMedia(principal, scope));
}

export function POST(request: NextRequest, { params }: Context) {
  return websiteRead(params, async ({ principal, scope }) => {
    requireSameOriginMutation(request);
    await service.listAvailableMedia(principal, scope);
    const length = Number(request.headers.get("content-length") ?? 0);
    if (!Number.isSafeInteger(length) || length <= 0) throw new ApiError(411, "Image size required");
    if (length > MAX_IMAGE_UPLOAD_BYTES + 65536) throw new ApiError(413, "Image too large");
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size > MAX_IMAGE_UPLOAD_BYTES) throw new ApiError(400, "Invalid image");
    const buffer = Buffer.from(await file.arrayBuffer());
    await validateRetailHeroUpload(buffer, file.type, file.size);
    const stored = await writeStoredImage(createStoredImageFilename(file.type, "hotel-website"), buffer, "PUBLIC", scope.organizationId);
    try { return await service.registerUploadedMedia(principal, scope, { url: stored.url, filename: stored.pathname, mimeType: file.type, sizeBytes: buffer.length }); }
    catch (error) { await deleteStoredImage(stored.pathname, scope.organizationId).catch(() => undefined); throw error; }
  });
}
