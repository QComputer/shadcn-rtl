import { handlePhoneStatusRequest } from "@/lib/customer-auth/phone-binding-api.server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handlePhoneStatusRequest(request, "customer");
}