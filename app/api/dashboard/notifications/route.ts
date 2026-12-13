import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import {
  ApiError,
  jsonError,
  requireAuthSession,
  requireCurrentOrganizationId,
  requireOrgAccess,
} from "@/lib/api-guards";
import { writeAuditLog } from "@/lib/audit-log";
import { webPushFoundationService } from "@/lib/services/web-push-foundation.service";

const createInAppNotificationSchema = z.object({
  organizationId: z.string().min(1),
  message: z.string().trim().min(1).max(500),
  type: z.string().trim().min(1).max(80).default("ORG_STAFF_BROADCAST"),
  dryRun: z.boolean().optional().default(false),
});

export async function GET(request: NextRequest) {
  try {
    const session = await requireAuthSession();
    const scope = request.nextUrl.searchParams.get("scope");
    const includeRead = scope === "all";
    const limitParam = Number(request.nextUrl.searchParams.get("limit") || "20");
    const take = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 100) : 20;

    const notifications = await prisma.notification.findMany({
      where: {
        targetUserId: session.user.id,
        ...(includeRead ? {} : { seen: false }),
      },
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        context: true,
        type: true,
        seen: true,
        readAt: true,
        createdAt: true,
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
          },
        },
      },
    });

    return NextResponse.json({
      trigger: notifications.length > 0,
      notifications,
    });
  } catch (error) {
    return jsonError(error, "Failed to fetch notifications");
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireAuthSession();
    const body = createInAppNotificationSchema.parse(await request.json());
    const organizationId = await requireCurrentOrganizationId(session, body.organizationId);
    await requireOrgAccess(session, organizationId, ["ADMIN", "MANAGER", "STAFF"]);

    const recipients = await prisma.organizationMember.findMany({
      where: {
        organizationId,
        isActive: true,
        role: { in: ["ADMIN", "MANAGER", "STAFF"] },
        userId: { not: session.user.id },
        user: {
          isActive: true,
          deletedAt: null,
        },
      },
      select: {
        userId: true,
      },
    });

    if (body.dryRun) {
      const subscriptionCount = await prisma.pushSubscription.count({
        where: { organizationId, customerId: { in: recipients.map(({ userId }) => userId) }, isActive: true },
      });
      return NextResponse.json({ dryRun: true, recipientCount: recipients.length, created: 0, pushSubscriptionCount: subscriptionCount });
    }

    if (recipients.length === 0) {
      return NextResponse.json({ recipientCount: 0, created: 0 });
    }

    const result = await prisma.notification.createMany({
      data: recipients.map((recipient) => ({
        targetUserId: recipient.userId,
        organizationId,
        createdByUserId: session.user.id,
        context: body.message,
        type: body.type,
      })),
    });

    let pushSuccessCount = 0;
    let pushFailureCount = 0;
    let pushSubscriptionCount = 0;
    for (const recipient of recipients) {
      try {
        const result = await webPushFoundationService.sendToCustomer({
          organizationId,
          customerId: recipient.userId,
          actorUserId: session.user.id,
          title: "اعلان جدید سازمان",
          body: body.message,
          targetUrl: "/dashboard/notifications",
          preferenceKind: "transactional",
          dryRun: false,
        });
        pushSuccessCount += result.successCount;
        pushFailureCount += result.failureCount;
        pushSubscriptionCount += result.subscriptionCount;
      } catch {
        // In-app notifications are already saved; a push failure must not undo them.
        pushFailureCount += 1;
      }
    }

    await writeAuditLog({
      action: "CREATE",
      entityType: "Notification",
      entityId: organizationId,
      description: "Organization staff notification sent",
      newValue: {
        type: body.type,
        recipientCount: result.count,
        pushSuccessCount,
        pushFailureCount,
        pushSubscriptionCount,
        dryRun: false,
      },
      userId: session.user.id,
      organizationId,
    });

    return NextResponse.json({ recipientCount: recipients.length, created: result.count, pushSuccessCount, pushFailureCount, pushSubscriptionCount }, { status: 201 });
  } catch (error) {
    if (error instanceof ApiError) return jsonError(error);
    return jsonError(error, "Failed to create in-app notification");
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await requireAuthSession();
    const body = (await request.json().catch(() => ({}))) as { ids?: string[]; seen?: boolean };
    const ids = Array.isArray(body.ids)
      ? body.ids.filter((id): id is string => typeof id === "string" && id.length > 0)
      : [];
    const seen = body.seen ?? true;

    if (ids.length === 0) {
      return NextResponse.json({ updated: 0 });
    }

    const result = await prisma.notification.updateMany({
      where: {
        id: { in: ids },
        targetUserId: session.user.id,
      },
      data: {
        seen,
        readAt: seen ? new Date() : null,
      },
    });

    return NextResponse.json({ updated: result.count });
  } catch (error) {
    return jsonError(error, "Failed to mark notifications as seen");
  }
}
