import type { Prisma } from "@prisma/client";
import { getWebPushRuntimeConfig, webPushFoundationService } from "@/lib/services/web-push-foundation.service";
import { deliveryAttemptRecorder } from "@/lib/notifications/delivery-attempt-recorder";
import type { HotelGuestBookingRequestStatus } from "@/lib/hotel/domain/guest-booking-request";

const requestStatusLabels: Record<HotelGuestBookingRequestStatus, string> = {
  RECEIVED: "دریافت‌شده", IN_REVIEW: "در حال بررسی", OPTION_OFFERED: "پیشنهاد ارائه‌شده",
  UNAVAILABLE: "ناموجود", DECLINED: "ردشده", CLOSED: "بسته‌شده",
};

export function hotelRequestStatusMessage(status: HotelGuestBookingRequestStatus): string {
  return `وضعیت درخواست اقامت به «${requestStatusLabels[status]}» تغییر کرد.`;
}

/** Record notifications in the same transaction as the request, so retries cannot duplicate them. */
export async function recordGuestRequestNotifications(tx: Prisma.TransactionClient, organizationId: string): Promise<string[]> {
  return recordHotelRequestActivity(tx, organizationId, "HOTEL_GUEST_REQUEST", "درخواست اقامت جدیدی ثبت شد؛ صندوق درخواست‌های مهمان را بررسی کنید.");
}

/** Record each committed request transition alongside its transaction. */
export async function recordHotelRequestActivity(tx: Prisma.TransactionClient, organizationId: string, type: string, context: string): Promise<string[]> {
  const members = await tx.organizationMember.findMany({
    where: { organizationId, isActive: true, role: { in: ["ADMIN", "MANAGER"] }, user: { isActive: true, deletedAt: null } },
    select: { userId: true },
  });
  const ids = [...new Set(members.map((member) => member.userId))];
  if (ids.length) await tx.notification.createMany({ data: ids.map((targetUserId) => ({
    organizationId, targetUserId, context, type, seen: false,
  })) });
  return ids;
}

/** Push is best effort: the in-app record is durable even if a provider fails. */
export async function pushGuestRequestNotifications(organizationId: string, propertyId: string, ids: string[]): Promise<void> {
  const enabled = getWebPushRuntimeConfig().realSendEnabled;
  await Promise.allSettled(ids.map(async (customerId) => {
    let status: "SENT" | "FAILED" | "SKIPPED" = "SKIPPED";
    let reason: string | undefined = enabled ? undefined : "Real Web Push is disabled";
    let metadata: Record<string, number | boolean> = {};
    if (enabled) {
      try {
        const result = await webPushFoundationService.sendToCustomer({
          organizationId, customerId, title: "درخواست اقامت جدید", body: "یک درخواست جدید در انتظار بررسی است.",
          preferenceKind: "transactional", dryRun: false,
          targetUrl: `/fa/dashboard/hotel-operations/${encodeURIComponent(organizationId)}/${encodeURIComponent(propertyId)}/guest-requests`,
        });
        metadata = { subscriptionCount: result.subscriptionCount, successCount: result.successCount, failureCount: result.failureCount };
        status = result.failureCount > 0 ? "FAILED" : result.successCount > 0 ? "SENT" : "SKIPPED";
        if (result.skipped) reason = "Web Push preference is disabled";
        else if (!result.subscriptionCount) reason = "No active push subscription";
        else if (result.failureCount) reason = "One or more push deliveries failed";
      } catch {
        status = "FAILED";
        reason = "Web Push delivery failed";
      }
    }
    await deliveryAttemptRecorder.record({ organizationId, targetUserId: customerId, channel: "WEB_PUSH", purpose: "HOTEL_GUEST_REQUEST", status, retryable: false, lastErrorText: reason, metadata });
  }));
}
