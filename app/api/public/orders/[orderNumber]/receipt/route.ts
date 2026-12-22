import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError, requireSameOriginMutation } from "@/lib/api-guards";
import { legacyOrderViewer } from "@/lib/services/legacy-order-viewer.server";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { requireCartStore } from "@/lib/retail/cart-access.server";
import { submitLegacyOrderReceipt } from "@/lib/services/legacy-order-receipt.service";

const maxReceiptBytes = 5 * 1024 * 1024;
const maxMultipartBytes = maxReceiptBytes + 16_384;

async function readReceiptForm(request: NextRequest) {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data;")) {
    throw new ApiError(415, "یک تصویر فیش انتخاب کنید.");
  }
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "ارسال فیش معتبر نیست.");
  const chunks: Buffer[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxMultipartBytes) {
        await reader.cancel().catch(() => {});
        throw new ApiError(413, "حجم تصویر فیش باید حداکثر ۵ مگابایت باشد.");
      }
      chunks.push(Buffer.from(value));
    }
    return await new Response(Buffer.concat(chunks), { headers: { "Content-Type": contentType } }).formData();
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(400, "ارسال فیش معتبر نیست.");
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ orderNumber: string }> }) {
  try {
    requireSameOriginMutation(request);
    const organization = await requireCartStore(request, request.nextUrl.searchParams.get("organization") ?? "");
    const limit = checkRateLimit({ key: `legacy-receipt:${organization.id}:${getClientIp(request.headers)}`, limit: 15, windowMs: 60_000 });
    if (!limit.allowed) throw new ApiError(429, "تعداد تلاش‌ها زیاد است. کمی بعد دوباره تلاش کنید.");
    if (Number(request.headers.get("content-length")) > maxMultipartBytes) {
      throw new ApiError(413, "حجم تصویر فیش باید حداکثر ۵ مگابایت باشد.");
    }
    const form = await readReceiptForm(request);
    if (form.getAll("receipt").length !== 1 || form.getAll("token").length > 1 ||
        [...form.keys()].some((key) => !["receipt", "token"].includes(key))) {
      throw new ApiError(400, "ارسال فیش معتبر نیست.");
    }
    const receipt = form.get("receipt");
    if (!(receipt instanceof File) || !receipt.size || receipt.size > maxReceiptBytes) {
      throw new ApiError(400, "یک تصویر فیش تا ۵ مگابایت انتخاب کنید.");
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(receipt.type)) {
      throw new ApiError(415, "فرمت تصویر باید JPEG، PNG یا WebP باشد.");
    }
    const viewer = await legacyOrderViewer(request, organization.id);
    const rawToken = form.get("token");
    const report = await submitLegacyOrderReceipt({
      orderNumber: (await params).orderNumber,
      organizationId: organization.id,
      organizationSlug: organization.slug,
      ...viewer,
      token: typeof rawToken === "string" && rawToken.length <= 128 ? rawToken.trim() || null : null,
    }, Buffer.from(await receipt.arrayBuffer()), receipt.type);
    return NextResponse.json(report, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return jsonError(error, "ارسال فیش ناموفق بود.");
  }
}
