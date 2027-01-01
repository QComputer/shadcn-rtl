import "server-only";
import type { PrismaClient } from "@prisma/client";

export type CustomerCapabilities = {
  hasPhoneIdentity: boolean;
  hasActiveClubMembership: boolean;
  hasCustomerOrder: boolean;
  isCustomer: boolean;
};

type CapabilityDb = {
  userPhoneIdentity: {
    findUnique(args: { where: { userId: string }; select: { id: true; verifiedAt: true } }): Promise<{ id: string; verifiedAt: Date } | null>;
  };
  customerClubMembership: {
    findFirst(args: { where: { customerId: string; status: "ACTIVE"; organizationId?: string }; select: { id: true } }): Promise<{ id: string } | null>;
  };
  order: {
    findFirst(args: { where: { customerId: string; organizationSlug?: string }; select: { id: true } }): Promise<{ id: string } | null>;
  };
};

export async function resolveCustomerCapabilities(input: {
  userId: string;
  organizationId?: string | null;
  organizationSlug?: string | null;
  db?: PrismaClient;
}): Promise<CustomerCapabilities> {
  const db = (input.db ?? (await import("@/lib/db")).prisma) as unknown as CapabilityDb;
  const [identity, membership, order] = await Promise.all([
    db.userPhoneIdentity.findUnique({
      where: { userId: input.userId },
      select: { id: true, verifiedAt: true },
    }),
    db.customerClubMembership.findFirst({
      where: {
        customerId: input.userId,
        status: "ACTIVE",
        ...(input.organizationId ? { organizationId: input.organizationId } : {}),
      },
      select: { id: true },
    }),
    db.order.findFirst({
      where: {
        customerId: input.userId,
        ...(input.organizationSlug ? { organizationSlug: input.organizationSlug } : {}),
      },
      select: { id: true },
    }),
  ]);

  return {
    hasPhoneIdentity: Boolean(identity?.verifiedAt),
    hasActiveClubMembership: Boolean(membership),
    hasCustomerOrder: Boolean(order),
    isCustomer: Boolean(identity?.verifiedAt || membership || order),
  };
}