import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError } from "@/lib/api-guards";
import { assertRetailMutationOrigin, requireRetailMerchantContext } from "@/lib/retail/merchant-context.server";
import { merchantReturnActionInput, reviewMerchantRetailReturn } from "@/lib/retail/returns.server";

export async function POST(request: NextRequest, { params }: { params: Promise<{ requestId: string }> }) {
  try {
    assertRetailMutationOrigin(request);
    const { context, session } = await requireRetailMerchantContext();
    const parsed = merchantReturnActionInput.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Return reconciliation details are invalid.");
    const result = await reviewMerchantRetailReturn({ context, actorUserId: session.user.id,
      requestId: (await params).requestId, ...parsed.data });
    return NextResponse.json({ request: result }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error, "Could not update the return request."); }
}
