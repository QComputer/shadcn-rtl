import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { orderService } from "@/lib/services/order.service";
import { createOrderSchema, orderFilterSchema } from "@/lib/validators";
import { ApiError, requireAuthSession } from "@/lib/api-guards";
import { prisma } from "@/lib/db";
import { randomUUID } from "crypto";
import { ZodError } from "zod";
import { legacyBankTransferEnabled } from "@/lib/legacy-order-payment";
import { appCookiePath } from "@/lib/app-base-path";

const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || "guest_session_id";

function getSessionId(request: NextRequest): string {
  const existingSessionId = request.cookies.get(SESSION_COOKIE_NAME);
  if (existingSessionId) return existingSessionId.value;
  return randomUUID();
}

function statusForError(error: unknown) {
  if (error instanceof ApiError) return error.status;
  if (error instanceof ZodError) return 400;
  if (!(error instanceof Error)) return 500;
  if (error.message === "Unauthorized") return 401;
  if (error.message.includes("Forbidden")) return 403;
  if (error.message.includes("not found")) return 404;
  if (error.message.includes("Cart is empty")) return 400;
  if (error.message.includes("Insufficient inventory")) return 409;
  if (error.message.includes("Promotion")) return 409;
  return 500;
}

function setGuestSessionCookie(request: NextRequest, sessionId: string, response: NextResponse) {
  if (!request.cookies.get(SESSION_COOKIE_NAME)) {
    response.cookies.set(SESSION_COOKIE_NAME, sessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 7,
      path: appCookiePath(),
    });
  }
  return response;
}

export async function GET(request: NextRequest) {
  try {
    const session = await requireAuthSession();
    const params = orderFilterSchema.parse(Object.fromEntries(request.nextUrl.searchParams));
    const role = session.user.organizationRole ?? session.user.role;
    let orders;
    if (session.user.role === "SUPER_ADMIN") {
      orders = await orderService.listAll(params);
    } else if (role === "CUSTOMER") {
      orders = await orderService.listAll({ ...params, customerId: session.user.id });
    } else if (session.user.organizationRole && session.user.organizationId) {
      const organizationId = session.user.organizationId;
      if (params.organizationId && params.organizationId !== organizationId) throw new ApiError(403, "Forbidden");
      if (role === "DRIVER") {
        const organization = await prisma.organization.findFirst({
          where: { id: organizationId, isActive: true, deletedAt: null }, select: { slug: true },
        });
        if (!organization) throw new ApiError(403, "Forbidden");
        orders = await orderService.listForDriver({ ...params, organizationSlug: organization.slug }, session.user.id);
      } else {
        orders = await orderService.list(params, organizationId);
      }
    } else if (role === "DRIVER") {
      orders = await orderService.listForDriver(params, session.user.id);
    }

    return NextResponse.json(orders ?? { data: [], total: 0, page: 1, pageSize: 20, totalPages: 0 });
  } catch (error) {
    console.error("Error listing orders:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: statusForError(error) },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const session = await auth();
    const data = createOrderSchema.parse(body);

    if (data.type === "DELIVERY" && !data.deliveryAddress) {
      return NextResponse.json(
        { error: "Delivery address is required for delivery orders" },
        { status: 400 },
      );
    }

    const settings = await prisma.paymentSettings.findUnique({
      where: { organizationSlug: data.organizationSlug },
      select: { cardNumber: true, paymentMethodInt: true },
    });
    if (settings?.paymentMethodInt === 1 &&
        (!legacyBankTransferEnabled(settings) || !["BANK_TRANSFER", "CREDIT_CARD", "DEBIT_CARD"].includes(data.paymentMethod ?? ""))) {
      throw new ApiError(409, "این فروشگاه پرداخت از طریق انتقال بانکی را می‌پذیرد.");
    }
    if (settings?.paymentMethodInt === 2 && data.paymentMethod && data.paymentMethod !== "CASH") {
      throw new ApiError(409, "این فروشگاه پرداخت نقدی را می‌پذیرد.");
    }
    if (data.paymentMethod === "BANK_TRANSFER" && !legacyBankTransferEnabled(settings)) {
      throw new ApiError(409, "پرداخت از طریق انتقال بانکی برای این سفارش در دسترس نیست.");
    }

    let order;
    const customerId = session?.user?.id;

    if (customerId) {
      order = await orderService.create(data, customerId);
      return NextResponse.json(order, { status: 201 });
    }

    const sessionId = getSessionId(request);
    if (!/^(?:appointment-)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(sessionId)) {
      return NextResponse.json({ error: "Guest session is invalid" }, { status: 400 });
    }
    order = await orderService.createForGuest(data, sessionId);
    const response = NextResponse.json(order, { status: 201 });
    return setGuestSessionCookie(request, sessionId, response);
  } catch (error) {
    console.error("Error creating order:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Internal server error" },
      { status: statusForError(error) },
    );
  }
}
