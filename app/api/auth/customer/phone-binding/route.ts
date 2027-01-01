import { handlePhoneBindingRequest } from "@/lib/customer-auth/phone-binding-api.server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handlePhoneBindingRequest(request, "customer");
}