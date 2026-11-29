import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-guards";
import { requireRetailMerchantContext } from "@/lib/retail/merchant-context.server";
import { listMerchantRetailRefundRequests } from "@/lib/retail/refunds.server";

export async function GET() {
  try {
    const { context } = await requireRetailMerchantContext();
    return NextResponse.json({ requests: await listMerchantRetailRefundRequests(context) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return jsonError(error, "Could not load refund requests."); }
}
