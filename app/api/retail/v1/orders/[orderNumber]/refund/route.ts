import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError, requireSameOriginMutation } from "@/lib/api-guards";
import { requireCheckoutOwner } from "@/lib/retail/checkout-owner.server";
import { customerRefundRequestInput, getCustomerRetailRefund, submitCustomerRetailRefundRequest } from "@/lib/retail/refunds.server";

type Params = { params: Promise<{ orderNumber: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const organization = request.nextUrl.searchParams.get("organization")?.trim();
    if (!organization) throw new ApiError(400, "Store is required.");
    const { owner } = await requireCheckoutOwner(request, organization);
    const result = await getCustomerRetailRefund(owner, organization, (await params).orderNumber);
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
  } catch (error) { return jsonError(error, "Could not load refund status."); }
}

export async function POST(request: NextRequest, { params }: Params) {
  try {
    requireSameOriginMutation(request);
    const organizationSlug = request.nextUrl.searchParams.get("organization")?.trim();
    if (!organizationSlug) throw new ApiError(400, "Store is required.");
    const { owner } = await requireCheckoutOwner(request, organizationSlug);
    const parsed = customerRefundRequestInput.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Enter a refund request reason of 5 to 500 characters.");
    const result = await submitCustomerRetailRefundRequest({ owner, organizationSlug, orderNumber: (await params).orderNumber, reason: parsed.data.reason });
    return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error, "Could not submit refund request."); }
}
