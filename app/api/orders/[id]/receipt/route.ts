import { NextRequest, NextResponse } from "next/server";
import { ApiError, jsonError, requireAuthSession, requireOrderAccess, requireSameOriginMutation } from "@/lib/api-guards";
import { prisma } from "@/lib/db";
import { readRetailReceipt } from "@/lib/retail/receipt-storage.server";

const roles = ["ADMIN", "MANAGER"] as const;
type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  try {
    const session = await requireAuthSession();
    const { id } = await params;
    const order = await requireOrderAccess(session, id, [...roles]);
    const reportId = request.nextUrl.searchParams.get("report");
    const report = await prisma.retailPaymentReport.findFirst({
      where: { ...(reportId ? { id: reportId } : {}), orderId: id, kind: "BANK_RECEIPT", receiptKey: { not: null },
        order: { retailCheckoutKey: null }, organization: { slug: order.organizationSlug } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { receiptKey: true, organizationId: true },
    });
    if (!report?.receiptKey) throw new ApiError(404, "فیش واریز پیدا نشد.");
    const { buffer, contentType } = await readRetailReceipt(report.receiptKey, report.organizationId);
    return new NextResponse(new Uint8Array(buffer), {
      headers: { "Content-Type": contentType, "Cache-Control": "private, no-store",
        "Content-Disposition": "inline; filename=receipt", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    return jsonError(error, "بارگذاری فیش ناموفق بود.");
  }
}

export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    requireSameOriginMutation(request);
    const session = await requireAuthSession();
    const { id } = await params;
    const order = await requireOrderAccess(session, id, [...roles]);
    const reportId = request.nextUrl.searchParams.get("report");
    if (!reportId) throw new ApiError(400, "شناسهٔ فیش لازم است.");
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id" = ${id} FOR UPDATE`;
      const result = await tx.retailPaymentReport.updateMany({
        where: { id: reportId, orderId: id, status: "PENDING_REVIEW", kind: "BANK_RECEIPT",
          order: { retailCheckoutKey: null, paymentStatus: "PENDING", deletedAt: null },
          organization: { slug: order.organizationSlug } },
        data: { status: "REJECTED", reviewedById: session.user.id, reviewedAt: new Date() },
      });
      if (!result.count) throw new ApiError(409, "فیشی برای بررسی باقی نمانده است.");
    });
    return NextResponse.json({ status: "REJECTED" });
  } catch (error) {
    return jsonError(error, "رد فیش ناموفق بود.");
  }
}
