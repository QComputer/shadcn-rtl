import "server-only";

import type { NextRequest } from "next/server";
import { ApiError, requireAuthSession, requireCustomerRequestContext } from "@/lib/api-guards";

export async function legacyOrderViewer(request: NextRequest, organizationId: string) {
  const cookie = request.cookies.get(process.env.SESSION_COOKIE_NAME || "guest_session_id")?.value;
  const guestSessionId = cookie && /^(?:appointment-)?[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cookie)
    ? cookie : null;
  let customerId: string | null = null;
  try {
    const session = await requireAuthSession();
    if (session.user.role === "CUSTOMER" && session.user.phoneSessionId) {
      const context = await requireCustomerRequestContext(request, session);
      if (context.organizationId === organizationId) customerId = session.user.id;
    }
  } catch (error) {
    if (!(error instanceof ApiError) || ![401, 403].includes(error.status)) throw error;
  }
  return { customerId, guestSessionId };
}
