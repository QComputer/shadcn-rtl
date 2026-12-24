import { processCustomerUssdEnrollmentRequest } from "@/lib/customer-auth/ussd.server";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "no-store, private" };

export async function GET(request: Request, { params }: { params: Promise<{ publicId: string }> }) {
  const { publicId } = await params;
  const url = new URL(request.url);
  const ip = (request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim() || request.headers.get("x-real-ip")?.trim() || "unknown").slice(0, 256);
  const result = await processCustomerUssdEnrollmentRequest({ publicId, searchParams: url.searchParams, ip });
  return new Response(result, { status: 200, headers: { ...noStore, "Content-Type": "text/plain; charset=utf-8" } });
}
