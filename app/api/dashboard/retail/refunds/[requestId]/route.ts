import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError } from "@/lib/api-guards";
import { assertRetailMutationOrigin, requireRetailMerchantContext } from "@/lib/retail/merchant-context.server";
import { merchantRefundActionInput, reviewMerchantRetailRefund } from "@/lib/retail/refunds.server";

export async function POST(request: NextRequest, { params }: { params: Promise<{ requestId: string }> }) {
  try {
    assertRetailMutationOrigin(request);
    const { context, session } = await requireRetailMerchantContext();
    const parsed = merchantRefundActionInput.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Refund action details are invalid.");
    const result = await reviewMerchantRetailRefund({ context, actorUserId: session.user.id, requestId: (await params).requestId, ...parsed.data });
    return NextResponse.json({ request: result }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error, "Could not update refund request."); }
}
