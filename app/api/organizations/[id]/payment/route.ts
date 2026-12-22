import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { updatePaymentSettingsSchema } from "@/lib/validators";
import { ApiError, jsonError, requireAuthSession, requireSameOriginMutation, resolveManageableOrganizationId } from "@/lib/api-guards";
import { hasPermission } from "@/lib/types";

async function resolveOrganizationSlug(session: Awaited<ReturnType<typeof requireAuthSession>>, requestedId: string) {
  const organizationId = await resolveManageableOrganizationId(session, requestedId);
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { slug: true },
  });

  if (!organization?.slug) {
    throw new ApiError(404, "Organization not found");
  }

  return organization.slug;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireAuthSession();
    const { id } = await params;
    const organizationSlug = await resolveOrganizationSlug(session, id);

    const paymentSettings = await prisma.paymentSettings.findUnique({
      where: { organizationSlug },
    });

    return NextResponse.json(paymentSettings || {});
  } catch (error) {
    console.error("Error getting settings:", error);
    return jsonError(error, "Internal server error");
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireAuthSession();
    const { id } = await params;
    const organizationSlug = await resolveOrganizationSlug(session, id);
    const effectiveRole = session.user.organizationRole ?? session.user.role;
    if (!hasPermission(effectiveRole, "payment:manage")) {
      throw new ApiError(403, "Forbidden");
    }
    requireSameOriginMutation(request);
    const { legacyCheckoutMessage, ...data } = updatePaymentSettingsSchema.parse(await request.json());

    const paymentSettings = await prisma.$transaction(async (tx) => {
      const result = await tx.paymentSettings.upsert({
        where: { organizationSlug }, update: data, create: { organizationSlug, ...data },
      });
      if (legacyCheckoutMessage === undefined) return result;
      await tx.$executeRaw`UPDATE "PaymentSettings"
        SET settings = (CASE WHEN jsonb_typeof(settings) = 'object' THEN settings ELSE '{}'::jsonb END)
          || jsonb_build_object('legacyCheckoutMessage', ${legacyCheckoutMessage}::text)
        WHERE "organizationSlug" = ${organizationSlug}`;
      return tx.paymentSettings.findUniqueOrThrow({ where: { organizationSlug } });
    });

    return NextResponse.json(paymentSettings);
  } catch (error) {
    console.error("Error updating settings:", error);
    return jsonError(error, "Internal server error");
  }
}
