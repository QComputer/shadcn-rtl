import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError } from "@/lib/api-guards";
import { assertRetailMutationOrigin, requireRetailMerchantContext } from "@/lib/retail/merchant-context.server";
import { getSnappPayMerchantReadiness } from "@/lib/retail/snappay-merchant-readiness.server";
import { getRetailPaymentPolicy, retailPaymentPolicyInput, saveRetailPaymentPolicy } from "@/lib/retail/payment-policy.server";

export async function GET() {
  try {
    const { context } = await requireRetailMerchantContext();
    const [settings, snappPay] = await Promise.all([
      getRetailPaymentPolicy(context.organizationSlug),
      getSnappPayMerchantReadiness(context.organizationId),
    ]);
    return NextResponse.json({ organizationId: context.organizationId, settings, snappPay }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch (error) { return jsonError(error, "Could not load payment settings."); }
}

export async function PUT(request: NextRequest) {
  try {
    assertRetailMutationOrigin(request);
    const { context, session } = await requireRetailMerchantContext();
    const parsed = retailPaymentPolicyInput.safeParse(await request.json());
    if (!parsed.success) throw new ApiError(400, "Payment settings are invalid.");
    const saved = await saveRetailPaymentPolicy(context.organizationSlug, context.organizationId, session.user.id, parsed.data);
    const settings = parsed.data.installmentMarkupPercent === undefined
      ? await getRetailPaymentPolicy(context.organizationSlug) : saved;
    return NextResponse.json({ settings });
  } catch (error) { return jsonError(error, "Could not save payment settings."); }
}
