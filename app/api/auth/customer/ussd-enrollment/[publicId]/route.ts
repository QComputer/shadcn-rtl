import { processCustomerUssdEnrollmentRequest } from "@/lib/customer-auth/ussd.server";
import { CustomerPhoneAuthError } from "@/lib/customer-auth/core.server";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store, private" };

export async function GET(request: Request, { params }: { params: Promise<{ publicId: string }> }) {
  const { publicId } = await params;
  const url = new URL(request.url);
  const ip = (request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "unknown").slice(0, 256);
  try {
    const result = await processCustomerUssdEnrollmentRequest({ publicId, searchParams: url.searchParams, ip });
    return new Response(result, { status: 200, headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } });
  } catch (error) {
    const msg = error instanceof CustomerPhoneAuthError ? "سرویس در دسترس نیست" : "خطای داخلی";
    return new Response(msg, { status: 200, headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } });
  }
}
