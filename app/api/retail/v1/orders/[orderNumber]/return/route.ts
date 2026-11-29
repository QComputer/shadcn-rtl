import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError, requireSameOriginMutation } from "@/lib/api-guards";
import { requireCheckoutOwner } from "@/lib/retail/checkout-owner.server";
import { customerReturnRequestInput, getCustomerRetailReturns, submitCustomerRetailReturnRequest } from "@/lib/retail/returns.server";

type Params = { params: Promise<{ orderNumber: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  try {
    const organization = request.nextUrl.searchParams.get("organization")?.trim();
    if (!organization) throw new ApiError(400, "Store is required.");
    const { owner } = await requireCheckoutOwner(request, organization);
    const result = await getCustomerRetailReturns(owner, organization, (await params).orderNumber);
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
  } catch (error) { return jsonError(error, "Could not load return status."); }
}

export async function POST(request: NextRequest, { params }: Params) {
  try {
    requireSameOriginMutation(request);
    const organizationSlug = request.nextUrl.searchParams.get("organization")?.trim();
    if (!organizationSlug) throw new ApiError(400, "Store is required.");
    const { owner } = await requireCheckoutOwner(request, organizationSlug);
    const parsed = customerReturnRequestInput.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Choose at least one item and enter a return request reason.");
    const result = await submitCustomerRetailReturnRequest({ owner, organizationSlug,
      orderNumber: (await params).orderNumber, ...parsed.data });
    return NextResponse.json(result, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error, "Could not submit the return request."); }
}
